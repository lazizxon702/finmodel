/** Pul harakati xatosi (HTTP holati bilan). ledger.service qayta eksport qiladi — eski importlar o'zgarmaydi. */
export class LedgerError extends Error {
  status: number;
  /** Klient uchun mashina o'qiydigan kod (masalan PERIOD_REASON — sabab so'rab qayta yuborish mumkin) */
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
