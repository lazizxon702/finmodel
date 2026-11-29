import { describe, expect, it } from 'vitest';
import { PHONE_CATALOG, PRODUCT_CATEGORIES, productEntryProblem, productItemProblem } from '../src/services/productCatalog';
import { PHONE_CATALOG as CLIENT_PHONES, PRODUCT_CATEGORIES as CLIENT_CATEGORIES } from '../../client/src/constants/phoneModels';

describe('tovar katalogi (3-vazifa)', () => {
  it('server va klient katalogi bir xil', () => {
    expect(PHONE_CATALOG).toEqual(CLIENT_PHONES);
    expect(PRODUCT_CATEGORIES).toEqual(CLIENT_CATEGORIES);
  });

  it('katalogdagi telefon — rang va xotira majburiy', () => {
    expect(productItemProblem({ productName: 'Samsung Galaxy A57 5G 256GB Black', color: 'Black', storageGb: '256GB' })).toBeNull();
    expect(productItemProblem({ productName: 'iPhone 17 Pro Max 256GB', color: '', storageGb: '256GB' })).toMatch(/rang/);
    expect(productItemProblem({ productName: 'iPhone 17 Pro Max', color: '', storageGb: '' })).toMatch(/xotira va rang/);
  });

  it('tovar turi + model', () => {
    expect(productItemProblem({ productName: 'Noutbuk MacBook Air M3' })).toBeNull();
    expect(productItemProblem({ productName: 'Kir mashina LG' })).toBeNull();
    expect(productItemProblem({ productName: 'Noutbuk' })).toMatch(/model yoki brend/);
    expect(productItemProblem({ productName: 'Smart soat -' })).toMatch(/model yoki brend/);
    expect(productItemProblem({ productName: 'Telefon Honor X8E 128GB Blue', color: 'Blue', storageGb: '128GB' })).toBeNull();
    expect(productItemProblem({ productName: 'Telefon Honor X8E' })).toMatch(/xotira va rang/);
  });

  it('katalogdan tashqari nomlar rad etiladi', () => {
    for (const n of ['-', '.', '17 pro max', 'Ishonch', 'Rebus', 'Macbook', 'iPhone 15 Pro']) {
      expect(productItemProblem({ productName: n, color: 'Black', storageGb: '128GB' })).toMatch(/katalogdan tanlanmagan/);
    }
  });

  it("tahrirda o'zgarmagan eski qatorlar tekshirilmaydi", () => {
    const old = [{ productName: 'Macbook', color: null, storageGb: null }];
    expect(productEntryProblem([{ productName: 'Macbook' }], old)).toBeNull();
    expect(productEntryProblem([{ productName: 'Macbook' }, { productName: '-' }], old)).toMatch(/katalogdan/);
  });
});
