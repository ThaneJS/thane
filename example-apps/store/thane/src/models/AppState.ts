import { Product } from './Product.js';

export interface AppStateProduct extends Product {
  cartCount: number;
}
