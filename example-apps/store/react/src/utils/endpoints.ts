import { ProductListApiResponse } from '../models/Endpoint';
import { GET } from './http';

export const getAllProducts = () => {
  return GET<ProductListApiResponse>(`/products`);
};
