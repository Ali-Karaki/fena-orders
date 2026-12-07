import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Alert } from '../components/ui';
import { dateTime } from '../format';

function Switch({ label, on, busy, onChange }: { label: string; on: boolean | undefined; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={on ?? false} disabled={on === undefined || busy} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** Demo controls: make refunds or emails fail, and see the emails the Notifications stub "sent". */
export function SimulationPage() {
  const queryClient = useQueryClient();
  const sim = useQuery({ queryKey: ['simulation'], queryFn: api.simulation });
  const emailSwitch = useQuery({ queryKey: ['email-switch'], queryFn: api.emailFailSwitch, retry: false });
  const emails = useQuery({ queryKey: ['emails'], queryFn: api.emails, refetchInterval: 2000, retry: false });

  const setRefund = useMutation({
    mutationFn: api.setRefundFail,
    onSuccess: (data) => queryClient.setQueryData(['simulation'], data),
  });
  const setEmail = useMutation({
    mutationFn: api.setEmailFail,
    onSuccess: (data) => queryClient.setQueryData(['email-switch'], data),
  });

  return (
    <section className="narrow-wide">
      <h1>Simulation</h1>
      <p className="muted">
        Payments are simulated on each order page. Here you can make the other moving parts fail, to see that
        orders and payments are not affected and nothing is lost.
      </p>

      <div className="card">
        <h2 className="flush">Refund provider</h2>
        <Switch
          label="Make every refund attempt fail"
          on={sim.data?.refundFail}
          busy={setRefund.isPending}
          onChange={(v) => setRefund.mutate(v)}
        />
        <p className="muted small">
          A refund is retried 5 times with growing waits (about 15 seconds in all), then marked "Refund failed".
          The customer can ask for it again. Turn this off before the last try and the refund goes through.
        </p>
        {(sim.error || setRefund.error) && <Alert kind="error">{(sim.error ?? setRefund.error)!.message}</Alert>}
      </div>

      <div className="card">
        <h2 className="flush">Email delivery</h2>
        <Switch
          label="Make every email fail"
          on={emailSwitch.data?.enabled}
          busy={setEmail.isPending}
          onChange={(v) => setEmail.mutate(v)}
        />
        <p className="muted small">
          Owned by the Notifications stub, not by Orders. Payments still succeed; each email is retried up to 8
          times with growing waits (about 2 minutes) and sent once the switch is off.
        </p>
        {emailSwitch.error && (
          <Alert kind="error">The Notifications stub is not reachable. Start it with npm run dev.</Alert>
        )}
      </div>

      <div className="card">
        <h2 className="flush">Emails sent</h2>
        <p className="muted small">The last emails the Notifications stub logged instead of sending. Newest first.</p>
        {emails.data?.length === 0 && <p className="muted">None yet. Pay for an order to get one.</p>}
        <ul className="emails">
          {emails.data?.map((e) => (
            <li key={e.eventId}>
              <details>
                <summary>
                  <strong>{e.subject}</strong> <span className="muted small">to {e.to} · {dateTime(e.sentAt)}</span>
                </summary>
                <pre>{e.text}</pre>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
