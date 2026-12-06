import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/** Sanity limit per line (plan F4). */
export const MAX_QUANTITY = 99;

export class LineRequest {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

/** The body of both POST /orders/quote and POST /orders. */
export class OrderRequest {
  @IsEmail()
  email: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => LineRequest)
  lines: LineRequest[];

  @IsOptional()
  @IsString()
  @Length(1, 40)
  couponCode?: string | null;
}
