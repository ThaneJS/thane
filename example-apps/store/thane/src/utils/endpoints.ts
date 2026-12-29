import type { ProductListApiResponse } from '../models/Endpoint.js';
import { GET } from './http.js';

export const getAllProducts = (signal?: AbortSignal) => {
  return GET<ProductListApiResponse>('/products', signal);
};
