import type { ProductListApiResponse } from '../models/Endpoint.js';
import { GET } from './Http.js';

export const getAllProducts = (signal?: AbortSignal) => {
  return GET<ProductListApiResponse>('/products', signal);
};
