import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** `?page=&pageSize=` (default 1/20, max 100). Extend this DTO for list query strings. */
export class PageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page: number =
    1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}

export const pageArgs = (q: { page?: number; pageSize?: number }) => {
  const page = q.page ?? 1;
  const pageSize = q.pageSize ?? 20;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
};

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export const paged = <T>(
  items: T[],
  total: number,
  page: number,
  pageSize: number,
): Paged<T> => ({ items, total, page, pageSize });
