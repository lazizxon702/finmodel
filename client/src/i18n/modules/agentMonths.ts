import { defineModule } from '../types';

// Agentlarga qarzimiz oyma-oy (egasi, 25.12.2026): ProviderMonths.tsx (kind="agent"), AgentPayoutPicker.tsx
export default defineModule({
  uz: {
    'agentMonths.tab': "Agentlarga qarzimiz",
    'agentMonths.provider': "Agent",
    'agentMonths.expected': "Agent ulushi",
    'agentMonths.paid': "Berganimiz",
    'agentMonths.debt': "Qarzimiz",
    'agentMonths.all_total': "Agentlarga qarzimiz, jami",
    'agentMonths.this_payment': "Shu chiqim: {name}",
    'agentMonths.all_left': "Chiqimdan keyin qarzimiz",
    'agentMonths.empty': "Bu agentda ulushi bor chek yo'q",
    'agentMonths.hint': "Har oy alohida: to'lov faqat o'z oyi cheklarini yopadi, avans keyingi oyga o'zi o'tmaydi. Faqat \"Agent ulushini to'lash\" orqali kiritilgan to'lovlar hisobga olinadi.",
  },
  ru: {
    'agentMonths.tab': "Наш долг агентам",
    'agentMonths.provider': "Агент",
    'agentMonths.expected': "Доля агента",
    'agentMonths.paid': "Мы выплатили",
    'agentMonths.debt': "Мы должны",
    'agentMonths.all_total': "Итого мы должны агентам",
    'agentMonths.this_payment': "Этот расход: {name}",
    'agentMonths.all_left': "Останемся должны",
    'agentMonths.empty': "У этого агента нет чеков с долей",
    'agentMonths.hint': "Каждый месяц считается отдельно: выплата закрывает чеки только своего месяца, аванс сам на следующий месяц не переходит. Учитываются только выплаты, внесённые через «Выплата доли агента».",
  },
  en: {
    'agentMonths.tab': "We owe agents",
    'agentMonths.provider': "Agent",
    'agentMonths.expected': "Agent share",
    'agentMonths.paid': "We paid",
    'agentMonths.debt': "We owe",
    'agentMonths.all_total': "We owe agents, total",
    'agentMonths.this_payment': "This expense: {name}",
    'agentMonths.all_left': "We will still owe",
    'agentMonths.empty': "This agent has no cheques with a share",
    'agentMonths.hint': "Each month stands alone: a payment only clears cheques of its own month, and an advance does not move to the next month by itself. Only payments entered through \"Pay agent share\" are counted.",
  },
});
