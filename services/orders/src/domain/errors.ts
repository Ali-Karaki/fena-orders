/**
 * A rule the request broke. `code` is stable for clients and tests; `message` is shown to people.
 * The API maps these to 4xx responses (409 for state conflicts, 422 for the rest).
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: 404 | 409 | 422 = 422,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
