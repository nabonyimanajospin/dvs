/** Shared API response envelope — mirrors backend `ApiResponse`. */
export type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code?: string } | null;
  request_id?: string | null;
};

export type Paginated<T> = {
  total: number;
  limit: number;
  offset: number;
  items: T[];
};
