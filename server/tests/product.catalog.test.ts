import { describe, expect, it } from 'vitest';
import { PHONE_CATALOG, PRODUCT_CATEGORIES, needsImei, productEntryProblem, productItemProblem } from '../src/services/productCatalog';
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

  it("ro'yxatda yo'q tovar qo'lda yoziladi (01.12): to'ldirgich rad; telefonga o'xshasa rang va xotira majburiy", () => {
    for (const n of ['Changyutgich Dyson V15', 'Velosiped', 'Macbook', 'Массажное кресло']) {
      expect(productItemProblem({ productName: n })).toBeNull();
    }
    for (const n of ['-', '.', '12', 'ab', '']) {
      expect(productItemProblem({ productName: n, color: 'Black', storageGb: '128GB' })).toMatch(/to'liq yozing/);
    }
    for (const n of ['17 pro max', 'iPhone 15 Pro', 'Redmi Note 13', 'айфон 15']) {
      expect(productItemProblem({ productName: n })).toMatch(/xotira va rang/);
      expect(productItemProblem({ productName: n, color: 'Black', storageGb: '128GB' })).toBeNull();
    }
  });

  it("IMEI faqat telefonda majburiy: maishiy texnika omborga IMEI'siz kiradi (01.12)", () => {
    for (const n of ['Kir mashina LG', 'Muzlatgich Samsung RB', 'Kofe mashinka', 'Noutbuk MacBook Air M3', 'Changyutgich Dyson V15', 'Televizor Samsung 55', 'Samsung muzlatgich RB37', 'Xiaomi televizor 43']) {
      expect(needsImei(n)).toBe(false);
    }
    for (const n of ['iPhone 17 Pro Max 256GB Silver', 'Samsung Galaxy A18 128GB Black', 'Telefon Honor X8E', 'Redmi Note 13', '17 pro max', '', '-', null]) {
      expect(needsImei(n)).toBe(true);
    }
  });

  it("tahrirda o'zgarmagan eski qatorlar tekshirilmaydi", () => {
    const old = [{ productName: '-', color: null, storageGb: null }];
    expect(productEntryProblem([{ productName: '-' }], old)).toBeNull();
    expect(productEntryProblem([{ productName: '-' }, { productName: '.' }], old)).toMatch(/to'liq yozing/);
  });
});

describe("maishiy texnika IMEI'siz (egasi, 15.12.2026)", () => {
  it('brend yozilgan maishiy texnika — IMEI shart emas, telefonlar — shart', async () => {
    const { needsImei } = await import('../src/services/productCatalog');
    for (const n of ['Пылесос Samsung VCC8824H35', 'Televizor Samsung televizor, Braun gladilka', 'Gladilniy', 'Дазмол', 'Macbook', 'Air pro', 'Smart soat Watch', 'Bug generator dazmoli'])
      expect(needsImei(n), n).toBe(false);
    for (const n of ['Samsung Galaxy A57 5G 128GB Awesome Navy', 'хонор 600 лайт', 'A07S 128GB Black', 'Telefon Honor 256GB Black', 'iPhone 17 256GB Silver', ''])
      expect(needsImei(n), n).toBe(true);
  });
});
