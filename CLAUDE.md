# FinModel / Macmobi ERP — loyiha holati va ish qoidalari

Bu fayl yangi suhbatda ishni davom ettirish uchun. Oxirgi yangilanish: 2026-12-12.

## >>> ENG YANGI HOLAT — 12.12.2026 (YANGI SUHBAT SHU YERDAN BOSHLASIN) <<<
**Holat:** hamma kod JONLIDA va GitHub'da (`main`, push 12.12 — commit c0c88ff; undan keyin faqat shu CLAUDE.md lokal commit'i). Lokal = GitHub. Ochiq ish yo'q, ishchi papka toza.
Pastdagi bandlar sana bo'yicha tarix; ziddiyat bo'lsa YANGI sanali band ustun. Pastdagi "push qilinmagan" yozuvlari ESKIRGAN (12.12 da hammasi push qilindi). Pastdagi "26.11 — YANGI SUHBAT SHU YERDAN" sarlavhasi ham eskirgan.

**Oxirgi katta ish (11–12.12):** kirim TZ ("ТЗ: приходы DDS", Claude Docs `DLmFbyaAmrpGdj84z6RWbj`) 1–7-bosqich JONLIDA — tafsiloti pastda "11.12" bandlarida: kirim turi/kontragent/valyuta, storno (kirim o'chirilmaydi), ichki o'tkazma, provayder to'lovini cheklarga bog'lash, qarz kartochkalari, moliyachi tasdig'i, asos fayli, kunlik kassa yopish, 5 hisobot (`/income-reports`), Spravochnikda yashirilgan do'kon/provayder ro'yxatdan yo'qoladi. TX-1842 jonlida o'chirildi.
Jonlida login qilib ICHIDAN KO'RILMAGAN (parol kiritish taqiqlangan) — faqat tashqaridan (yo'llar 401, klient to'plamida yangi kalitlar, baza jadvallari bor).

**EGASI QILISHI KERAK (aytilgan, bajarilgani noma'lum):**
1. Sahifani yangilash (Ctrl+Shift+R / ilovani yopib ochish) — aks holda eski oyna ("Kirim o'chirilmaydi" xatosi) chiqadi.
2. DDS → "Qarz kartochkalari" → "Provayderlar (foiz)": har provayderga foiz (masalan Rebus 87) va mos nomlar ("Iman rebus"). Foizsiz — kutilgan summa = chekdagi mijozga berilgan summa.
3. Qarz kartochkalarini ochish (busiz "Bizga qarz qaytarildi" kirimi saqlanmaydi).
4. Oy boshidagi qoldiq: DDS → "Oy boshidagi qoldiqni kiritish" (o'chirilgan TX-1842 92 101 600 edi; TZ da 71 101 600 so'm + 1 750 $ — qaysi biri to'g'ri, egasi tekshiradi). Jonlida hozir boshlang'ich qoldiq 0.
5. Xodimlarga: karta/hisob-raqam kirimi va naqd ≥ 10 mln — skrinsiz saqlanmaydi; provayder to'lovida chek belgilash majburiy; yopilgan kunga faqat moliyachi/admin yozadi.

**OCHIQ / QILINMAGAN (12.12):**
- Noyabr kirimlarini ko'chirish: `scripts/migrate-november-incomes.ts` jonli DRY-RUN qilingan (61 kirim, 36 avtomatik, 25 qo'lda), `--apply` QILINMAGAN — egasining "Ha"si va uning jurnali (KJ-…/UMR-… yozuvlar, Umirzoq 1 675 762 840 saytda yo'q) kerak.
- TZ dan qolgan: alohida $ kassa / nomli kartalar; kirimni tahrirlash (hozir storno + qayta kiritish); P&L'ni kirim turi bo'yicha qurish; bot/Sheets/ilova to'lovi tursiz yozadi.
- Egasi javob bermagan savollar: Jahongir fiksa 3 000 000 (kimga, qanday); #8492 (28.11, agent 460 000, foyda 0); 07.12 dagi "real chiqim 739 839 900" manbasi; 26.11 ro'yxatidagi savollar (Samsung, 10.11 sverka va h.k. — pastda).
- Repo PUBLIC (CLAUDE.md dagi biznes yozuvlari bilan) — egasiga Private qilish yana aytildi.

**24.12 kech — TO'LOVDA "DAVR" (TZ 6-bo'lim, egasi "Да, выкладывай"; JONLIDA — server+klient; login qilib ko'rilmagan):**
- `payMonth` / `fromYm` endi davr kaliti: "2026-12" | "2026-12-01..2026-12-15" | "ALL" (sxema o'zgarmagan). `calculation.service.ts`: `normalizePayPeriod`, `payPeriodRange`, `subtypeDealFilter`, `settleAdvances`, `providerMonthRows({within, outside, keep})`; qarz hisobi bitta joyda — `incomeLink.providerDebt`. `allocateLump` olib tashlandi.
- Pul faqat to'lovda belgilangan kichik turlar cheklariga ketadi: "Rebus, Iman, Alif RB, Novza RB" → Split RB / Variant RB ga TEGMAYDI; yolg'iz "Rebus" — hammasi.
- Davrni tahrirlash: `PUT /api/dds/:id {payMonth, editReason}` (ADMIN/CFO) → `changePayPeriodInTx`, qayta taqsimlanadi. Jonli bazada SINALMAGAN (integratsion test yozilgan, Mac'da o'tkazib yuborilgan). Klient `components/dds/PayPeriod.tsx`.
- JONLI BAZAGA YOZILDI: `scripts/redistribute-provider-period.ts --cp=Rebus --period=2026-12 --apply` (standart dry-run, qayta ishlatsa bo'ladi; nusxa `backups/provider-links-before-2026-12-24T14-18-33-486Z.json`). Dekabr qarzi: Novza RB 103 870 000, Alif RB 22 712 500, Iman 0 = 126 582 500; Variant RB 26 013 000, Split RB 12 071 000 (jami 164 666 500).
- #8535 HAL BO'LDI (egasi 24.12: "не продан, сумма от Умирзока — приход Ребуса, не на склад, а получил деньги"; JONLI BAZAGA YOZILDI): `scripts/fix-8535-rebus-2412.ts --apply` (BIR MARTALIK, nusxa `backups/deal8535-before-2026-12-24T14-46-10-929Z.json`) — sotuv №68 o'chirildi, TX-2509 (16 440 000, naqd, 12.12) → Rebus kirimi, chekka bog'landi; holat "Pul tushdi", ulush 16 575 000 (85%), foyda 2 827 500. Endi uch do'kon: 178 chek, to'langan 1 281 012 250, qarz 126 717 500 (jami dekabr 164 801 500). Kassa o'zgarmadi.
- Sotuvni oddiy "omborga qaytarish" (`resetDealsToWarehouse`) ulushni TO'G'RI hisoblaydi (sxema `rules.schemes` dan, 85%): 24.12 jonli o'qish — 262 ta sotilgan chekning hammasida to'g'ri, #8535 da ham 16 575 000. Oldingi "to'liq limit yozadi" degan ogohlantirish XATO edi — kod o'zgartirilmadi.
- 12–15.12 foizlari: egasi "saytdagidek to'g'ri" — o'zgartirilmaydi.
- #8404 (Novza RB, Paylater offline, 12 500 000) HAL BO'LDI (egasi: "оплатил Умирзок, но приход как от Ребуса", "2000$", "03.12, наличными"; JONLI BAZAGA YOZILDI): `scripts/add-8404-rebus-income-2412.ts --apply` (BIR MARTALIK, nusxa `backups/deal8404-before-2026-12-24T14-58-35-893Z.json`) — TX-2762, 2000$ × 12 000 = 24 000 000 naqd: 12 500 000 → #8404 ("Pul tushdi"), 11 500 000 → eng eski 5 chek. Uch do'kon: 178 chek, to'langan 1 305 012 250, QARZ 102 717 500 (Novza RB 87 596 000, Alif RB 15 121 500, Iman 0); jami dekabr 140 801 500.
- **#8404 ulushi 87% (egasi "Да, исправь"; JONLI BAZAGA YOZILDI):** Paylater Rebus'ga 12 500 000 beradi, Rebus 13% oladi → ulush 10 875 000, foyda 3 312 500 → 1 687 500; TX-2762 dan ortgan 1 625 000 → #9117. `scripts/fix-8404-87pct-2412.ts --apply` (BIR MARTALIK, nusxa `backups/deal8404-pct-before-2026-12-24T15-15-03-056Z.json`). Uch do'kon: 178 chek, kerak 1 406 104 750, to'langan 1 305 012 250, QARZ 101 092 500 (Novza RB 85 971 000, Alif RB 15 121 500); jami dekabr 139 176 500 — yuqoridagi raqamlar ESKIRGAN. Chek sxemasi "MINUS 0" edi: Paylater offline boshqa cheklari ham 100% hisoblanadi (faqat #8404 tuzatildi).
- **TX-2762 (2000$ = 24 000 000) O'CHIRILDI (egasi: "ошибочно написал", "именно его возвращать как там было"; JONLI BAZAGA YOZILDI):** `scripts/delete-tx2762-2412.ts --apply` (BIR MARTALIK, nusxa `backups/dds-delete-TX-2762-2026-12-24T15-54-28-427Z.json`); #8404 yana PENDING, 87% qoldi, umumiy to'lovlar bilan yopilgan; TX-2509 (16 440 000) tegilmadi. ENG YANGI: uch do'kon 178 chek, kerak 1 406 104 750, to'langan 1 281 012 250, QARZ 125 092 500 (Novza RB 103 870 000, Alif RB 21 222 500, Iman 0); jami dekabr 163 176 500. Jadvalning yangi nusxasi — "(исправлено 24.12, без 2000$)", eskisi ESKIRGAN.
- **SAYT EGASINING JADVALIGA TENGLASHTIRILDI (egasi: "это самый правильный вариант, в сайте тоже должен быть так", "Да, запиши"; JONLI BAZAGA YOZILDI):** `scripts/match-rebus-table-2412.ts --apply` (BIR MARTALIK, nusxa `backups/rebus-table-before-2026-12-24T17-18-57-097Z.json`): 41 chek ulushi — 12–13.12 Novza RB 84%, Alif RB 87%; 14–15.12 hammasi 86%; TX-2509 (16 440 000) sanasi 11.12; TX-1951 va umumiy to'lovlar qayta taqsimlandi. ENG YANGI: uch do'kon 178 chek, kerak 1 407 543 800, to'langan 1 281 012 250, QARZ 126 531 550 (Novza RB 103 870 000, Alif RB 22 661 550, Iman 0); jami dekabr 164 615 550. Yuqoridagi "12–15.12 foizlari saytdagidek" qarori va men yaratgan Sheets nusxalari ESKIRGAN — to'g'ri manba egasining jadvali. 12–13.12 dagi 19 chek foydasi ham ulush bo'yicha qayta hisoblandi (egasi "Да, пересчитай"): 34 797 000 → 16 594 000, `scripts/fix-profit-1213-2412.ts --apply` (BIR MARTALIK, nusxa `backups/profit-1213-before-2026-12-24T17-26-32-263Z.json`). Keyin 07, 10, 11.12 dagi 22 chek ham (egasi "Да, пересчитай"): −30 940 000, `scripts/fix-profit-0711-2412.ts --apply` (BIR MARTALIK, nusxa `backups/profit-0711-before-2026-12-24T17-33-44-199Z.json`). 178 chek foydasi jami 203 255 190, hammasi = ulush − mijozga − agent.
- **KIRIM FORMASIDA REBUS DO'KONLARI (egasi 24.12 kech: "когда буду выбирать Подвид ребус — в Контрагент только iman, split rb, alif rb, paylater rb, variant rb; payme rb это не ребус … делай изменение в сайте"; server+klient deploy, bazaga yozilmaydi):** `calculation.service.ts` `REBUS_STORES` (Iman, Novza RB, Alif RB, Split RB, Variant RB, Paylater RB) — kichik turda "Rebus" tanlansa kontragent o'rnida faqat shular, hammasi belgilangan holda, pulni Rebus yuborgan (`payerStores`, `DdsFormModal.tsx`); saqlanishi "Rebus, Iman, …". `rbStoreNames` yashirilgan Variant RB ni ham beradi. "Payme RB" formada "Payme" bo'lib alohida, Rebus bilan birga saqlanmaydi (400). "Paylater RB" do'koni bazada YO'Q — 0 ko'rinadi (#8404 Novza RB da). "Iman RB" = Iman + Novza RB deb olindi.
  Egasining yangi jadvali: 192 chek (+8 Variant RB, +6 Split RB), kerak 1 447 541 800, QARZ 166 529 550; saytda 191 chek, 164 615 550. Yagona farq — #8403 (Variant RB, 04.12, ulush 1 914 000): saytda sotuv №106 da Umirzoqqa sotilgan (10.12, 1 948 360, to'langan) — egasidan so'ralgan.
- **#8403 HAL BO'LDI (egasi 25.12: "умирзок помог продать товар к ребус, а не от нашего склада … приход как ребус", "Да, запиши"; JONLI BAZAGA YOZILDI):** `scripts/fix-8403-rebus-2512.ts --apply` (BIR MARTALIK, nusxa `backups/deal8403-before-2026-12-24T19-12-40-786Z.json`): chek sotuv №106 dan chiqarildi (qolgan 4 chek, 48 526 640, o'zgarmadi), TX-2668 → 48 526 640, yangi TX-2778 (1 948 360, naqd, 10.12, Rebus): 1 914 000 → #8403 ("Pul tushdi", foyda 297 000), 34 360 → #8338. Kassa o'zgarmadi. ENG YANGI Rebus dekabr: 192 chek (jadval bilan bir xil), kerak 1 447 541 800, to'langan 1 282 960 610, QARZ 164 581 190; uch do'kon qarzi 126 531 550. 1 948 360 — sotuv narxining sayt hisoblagan ulushi (5 telefon birga sotilgan), nakladnoy №71447 dagi haqiqiy narx tasdiqlanmagan. Saboq: Umirzoq orqali kelgan Rebus puli — Rebus kirimi (#8535, #8403).
- Egasining jadvali saytga moslandi: Google Sheets `1UG9nuk7JMH3kipxj0SL55rgosuqhQ1vrRupNZkEmIck` ("Прибыль по чекам — ноябрь 2026 (исправлено 24.12)", varaq "Ребус Новза декабрь"); asl fayl o'zgarmagan (Drive ulagichi katak tahrirlay olmaydi).

**24.12 — PROVAYDER QARZI OYMA-OY (TZ "Rebus/Iman", egasi "Да, выкладывай"; JONLIDA — baza, server, klient; login qilib ko'rilmagan):**
- Umumiy summa to'lovida "Qaysi oy uchun" (`payMonth`, sukut — to'lov sanasi oyi): faqat shu oy cheklari yopiladi, ortig'i shu oy avansi. Keyingi oyga faqat "Qoldiqni keyingi oyga o'tkazish" (`AdvanceCarry`, ADMIN/CFO, DDS yozuvi yo'q). "Cheklar bo'yicha" o'zgarmagan.
- Sxema (qo'shimcha): `DdsTransaction.payMonth/lump`, `DdsLink.fromYm`, `ProviderScheme.validTo`, `AdvanceCarry`, `CounterpartyRate` (foiz sana oralig'ida, sxemadan ustun). Qoidalar `calculation.service.ts` (`paymentBuckets`, `distributeMonth`, `providerMonthRows`, `withCounterpartyRates`); baza `services/providerMonths.service.ts`; yo'llar `/api/dds/provider-months` (+`/carry`), `/api/share-schemes/counterparty-rates` (+`/:id/apply`). Klient `ProviderMonths.tsx` (Qarz kartochkalari → "Oylar bo'yicha qarz", Kirim hisobotlari → Provayderlar), `ProviderRates.tsx`.
- JONLI BAZAGA YOZILDI: `scripts/split-provider-debt-by-month.ts --rebus85 --apply` (nusxa `backups/provider-months-before-2026-12-24T13-10-13-948Z.json`; to'liq zaxira ataylab olinmadi). Rebus (Iman bilan): noyabr qarzi 354 043 740, dekabr 157 875 000 (to'langan 1 264 572 250); Uzum: noyabr 1 822 290, dekabr 0, avans 31 628 610. 16.12 dan Rebus 85%: 39 chek, foyda −8 820 760.
- OCHIQ: TZ da dekabr qarzi 92 240 050 (173 chek), saytda 189 chek — Variant RB / Split RB cheklari va 16.12 gacha foizlar farqi; TX-2022 (92 400 000) noyabr cheklariga tanlangan, noyabrda qoldi.
- Integratsion testlar Mac'da o'tkazib yuboriladi (lokal baza yo'q).

**24.12 — TV EKRANI, DAVOMAT FAQAT GEOLOKATSIYA, SOTUV NARXINI TUZATISH (boshqa qurilmadan jonliga chiqqan, push qilinmagan edi):** kod Vercel'dagi jonli versiyadan olinib GitHub'ga birlashtirildi (885d394): `Role.TV`, `/api/tv/leaderboard`, `TvPage`; `attendancePlace` ofis IP'ni qabul qilmaydi; sotuv narxi olingan puldan kam bo'lsa `excessMode` CORRECT | REFUND.
SABOQ: deploy/`prisma db push` oldidan `prisma migrate diff` (DROP / enum qisqarishi bo'lmasin) va `vercel ls` (boshqa qurilmadan yangi deploy bormi) tekshirilsin; boshqa qurilma ishdan oldin `git pull` qilishi SHART.

**23.12 — UZUM / REBUS KIRIMI UMUMIY SUMMA BILAN (egasi: "cheklar bo'yicha qilmaslik kerak, ma'lum summa kirim bo'lib qarzdan ayrilsin yoki oldindan to'lov"; JONLIDA — server+klient deploy 23.12, commit 3a59e88; jonlida login qilib ko'rilmagan; bazaga sxema o'zgarishi yo'q):**
DDS → Kirim → "Provayder qaytargan pul": "Umumiy summa / Cheklar bo'yicha" tanlovi; sukut — umumiy summa faqat Rebus va Uzum (`calculation.service.ts` `LUMP_PAYERS`), boshqalarda cheklar. Server `POST /api/dds {lump: true}` → `incomeLink.planLumpPayment` + `allocateLump`: qarzdan ayriladi, ichkarida eng eski chekdan DdsLink yoziladi (hisobotlar uchun; TAXMIN), ortig'i avans (oldindan to'lov) — keyingi umumiy to'lovda avval ishlatiladi; izoh va moliyachi tasdig'i so'ralmaydi. Kichik turga "Uzum" qo'shildi.
Qarz = kontragent to'lanmagan, sotilmagan cheklari (01.11 dan) − avans. 23.12 jonli o'qish: Rebus 735 418 050, Uzum 422 006 989. OCHIQ: "Ilovalar qarzdorligi" (`/app-debts`) alohida hisob — bu kirim u yerdagi Uzum Bank qarzini kamaytirmaydi. Neon kvotasi 21.12 da tugagan edi (to'liq zaxiralar ~390 MB), 23.12 da baza ishlayapti — to'liq zaxirani kamroq ol.

**23.12 kech — 13 TA UZUM KIRIMI TURI TUZATILDI (egasi avval "o'chir", keyin "to'g'ri kirim qil" dedi; JONLI BAZAGA YOZILDI):** TX-2663, 2665–2667, 2669–2677 (02–23.12, karta, 327 100 000) "Boshqa kirim" → PROVIDER_RETURN / Uzum, 189 DdsLink; Uzum qarzi 422 006 989 → 94 906 989, kassa o'zgarmadi. `scripts/convert-uzum-incomes-2312.ts --apply` (BIR MARTALIK), nusxa `backups/uzum-incomes-before-2026-12-23T15-02-06-975Z.json` (to'liq zaxira ataylab olinmadi — Neon kvotasi).

**21.12 kech — ISH HAQI: HAMMA XODIMLAR + REGISTRATOR KPI 22.12 DAN (egasi; JONLIDA — server+klient deploy, commit'lar 7bbceb2, 2642a93; JONLI BAZAGA YOZILDI: zaxira `backups/db-raw-db-2026-12-21T13-00-09-777Z.json`, `scripts/set-registrator-fix-2112.ts --apply` — 3 registrator kartochkasida baseSalary 6 000 000 → 3 000 000, egasi "у них фикс по 3000000"):**
- `/payroll` "Xodimlar" yorlig'i (`GET /api/payroll/staff`, `performance.service.ts staffPayroll`): ADMIN/CFO — hamma (registrator, operator, fiksali xodim), REGISTRATURA — registratorlar, OPERATOR/AGENT — o'z agentligi operatorlari, boshqalar — xodimlar daraxti (COO hammasi). Bo'sh qatorlar (fiksa/chek/summa 0) va umumiy "registrator" logini yashirin. Menyu hamma rolda; `StaffPayroll.tsx`.
- Registrator: `KPI_START_YMD` = 2026-12-22 — oldingi cheklarga bonus yo'q; fiksa = eski qoida (kartochka fiksasi, davomat) 22.12 gacha + `kpiFixByFact` (KpiSettings.fixAmount ÷ oy ish kunlari × "Keldim" bosilgan kunlar) 22.12 dan; `fix.service` registrator summary faqat 22.12 gacha; `KpiResult.fixBreakdown`. 21.12 holati: G'anixo'ja 1 555 554, Sevinch_reg/Guzel 1 444 443 (har birida 3 kun "Kelmadi" — kartochkasiz kunlar, ehtimol).
- TAXMIN: "ertangi kundan" — 1–21.12 bonus YO'Q (egasiga aytildi).

**21.12 kech — #9076 LIMITI 1000 MARTA KATTA EDI (egasi "Да, исправь"; JONLI BAZAGA YOZILDI):** operator Iroda2 yechilgan limitni 18 432 000 000 kiritgan (mijoz limiti 18 432 000 to'g'ri), kassir tasdiqlagan → TX-2521 naqd chiqim 15 114 240 000. Zaxira `backups/db-raw-db-2026-12-21T12-32-34-685Z.json`, `scripts/fix-9076-limit-2112.ts --apply` (BIR MARTALIK): pul maydonlari ÷1000 (remainingLimit 0), TX-2521 15 114 240, do'kon daftari (Umida) yozuvi, AccountBalance CASH; AuditLog. Bugun (21.12) yechilgan limit 198 132 000. Fiksa va jarimalar yorlig'iga registratorlar KPI bonus/ish haqi ustunlari qo'shildi (commit 8a2cd16, jonlida). OCHIQ: Nafisa (nafisa) cheklari #9047/#9050/#9069 operatorsiz (agentId bo'sh); LIMIT bloki JONLIDA (commit 35a0fc4): `calculation.service.ts` `limitSanityProblem`, `LIMIT_SANITY_MAX` 100 000 000 — yechilgan limit > mijoz limiti (mijoz limiti > 0) yoki limit > 100 mln → 400 `LIMIT_RULE` (POST va PUT da summa o'zgarsa; admin sabab bilan); formada ogohlantirish.

**21.12 kech — ERKIN ISH VAQTI FAQAT REGISTRATORLARGA (egasi: "operatorlarda hech narsa o'zgarmasligi kerak edi", "Да, верни"; JONLIDA — server+klient deploy, bazaga yozilmaydi):** foydalanuvchi roli REGISTRATURA — erkin ish vaqti (09:00–21:00, 7 soat norma, oy bo'yicha yetishmagan soat jarimasi); QOLGANLAR (operatorlar) — eski 16.12 qoida: shaxsiy grafik (`rulesForEmployee`), kech >15 daq 25%, erta ketish ulushi, kelmadi 100% (`fixDayPenaltyStrict`, `summarizeFix({strict})`). `attendance.routes.ts` `flexUserIds`, `strictStatusOf` (19–21.12 da PRESENT bo'lib saqlangan operator belgilari kelish/ketish vaqtidan qayta baholanadi), `/today` `flex`, oy jadvalida `row.flex`; klient Davomat sahifasi operatorlarda eski belgilar va o'rtacha ulush. Jonli o'qish: operatorlar yana shaxsiy grafikda (masalan Muborak 13–20, kech 2, erta 1).

**21.12 — REGISTRATORLAR KPI ISH HAQI JONLIDA (egasi TZ "зарплата регистраторов по KPI" + "все показатели в дашбордах"; "Да, выкладывай"; zaxira `backups/db-raw-db-2026-12-21T11-51-40-224Z.json`, `prisma db push` ogohlantirishsiz, server+klient deploy, commit ac869f3):**
- Sxema (qo'shimcha): `Deal.registratorError/Note/At/ById`, `KpiRate` (providerId|storeId|standart, priority, rate, validFrom/validTo — tarix), `KpiSettings` (fix 3 000 000, cap 4 000 000, dailyThreshold 5, dailyMaxPriority 5, ±10 000, validFrom), `PayrollPeriod` (DRAFT/APPROVED/PAID), `PayrollLine` (surat, details Json), `PayrollAdjustment` (ym+userId, sabab ≥5).
- Qoida `calculation.service.ts` oxiri `computeRegistratorKpi`, `resolveKpiRate` (provayder → do'kon → standart), `kpiDailyRate`, `kpiSettingsFor`, `isKpiSharedLogin` ("registrator" logini hisoblanmaydi). Bonus faqat APPROVED; kunlik tartib tasdiq vaqti bo'yicha; xato chek — bonus 0, stavka jarima (chegaradan keyin). Testlar `tests/registrator.kpi.test.ts`; jonli tekshiruv: Ganixoja 01–19.12 = 117 chek, 2 054 000, 16 ta yuqori (TZ bilan mos).
- `services/payroll.service.ts` (stavkalar birinchi ochilishda SEED — Birzum 30k, Hamroh Nasiya 27k, Uzum Bank 24k, Trust 1 22k, Payme 20k, Imanum 18k, do'kon Alif RB 16k, boshqalar 12k, 01.12 dan), `routes/payroll.routes.ts` `/api/payroll` (me, '/', person/:id, brief, :ym/approve|paid|reopen, adjustments, kpi-rates, kpi-settings, xlsx) + `PATCH /api/deals/:id/registrator-error` (CFO/ADMIN; tasdiqlangan oyda 409).
- Klient `/payroll` (`PayrollPage`, `components/payroll/*`): registrator — "Mening ish haqim"; CFO/ADMIN — jamoa, grafiklar, tasdiq/to'lov/Excel, sozlamalar (o'zgartirish ADMIN). Dashbordlar: Samaradorlik (`kpi` blok, `registratorPay`), bosh dashbord `PayrollWidget`.
- Taxmin/OCHIQ: fiksa to'liq (tabelga bog'lanmagan); Employee.baseSalary registratorlarda 6 000 000 (Fiksa tabida) — TZ 3 000 000 bilan ziddiyat, egasiga aytildi; registratorsiz 337 chek bonussiz. Brauzerda ko'rilmagan (Mac'da lokal baza yo'q), jonlida login qilib ko'rilmagan.

**16.12 — FIKSA JARIMALARI + SAMARADORLIK DASHBORDLARI JONLIDA (egasi "Да, выкладывай"; server+klient deploy, commit'lar be643c2, e57a236, 6ece63d; bazaga sxema o'zgarishi YO'Q):**
- Qoida (`calculation.service.ts` oxiri `fixDayPenalty`, `workingDaysInMonth`, `FIX_RULES_START_YMD` = 2026-12-15): kunlik fiksa = Employee.baseSalary ÷ oy ish kunlari (dam olish kuni yo'q — 31 kun); kelmadi — 100%, 15 daq dan ortiq kech — 25%, ruxsatsiz erta ketish — yetishmagan vaqt ulushi; tasdiqlangan ariza (PERMIT, SICK, LATE, EARLY_LEAVE; 7 kungacha orqaga) yoki admin tuzatishi — 0. `services/fix.service.ts computeFix` (bazaga yozmaydi).
- Dashbordlar `services/performance.service.ts` (`buildPeople`, `personalDashboard`, `overviewDashboard`, ish haqi = fiksa to'lanadi + chekdan operator ulushi OPERATOR_SHARE_RULES), yo'llar `/api/performance/overview|me|person/:userId|fix`; klient `/performance` ("Samaradorlik", Jamoa), `components/performance/*`.
- JONLI BAZAGA YOZILDI `scripts/apply-fix-staff-1612.ts --scope=jahongir --apply` (nusxa `backups/fix-staff-before-2026-12-16T09-45-59-136Z.json`): 15 Jahongir operatori fiksa 3 000 000; registratorlar mavjud kartochkalarga bog'landi — Ganixoja → "G'anixo'ja" (Registratorlar boshlig'i, dam shanba), Sevinch → "Sevinch_reg", Guzel → "Guzel" (endi Registrator/Registratura, dam yakshanba), 10:00–19:00, fiksa 6 000 000. Operator "Sevinch" — operator.
- OCHIQ: Aziz, Lobar, Marjona, Shirin, Xonzoda — shaxsiy vaqt va dam olish kuni yo'q (umumiy 10:00–20:00, 31 ish kuni); registratorlar 15–16.12 da belgi qo'ya olmagan (kartochka yo'q edi) — "Kelmadi" bo'lib jarima tushgan; Asadbek/Nazirbek/Davlatbek/Farida operatorlariga fiksa YO'Q (egasi: faqat Jahongir).
- 16.12 boshqa: TX-2050 sanasi 02.12 ga ko'chirildi (`move-tx2050-date-1612.ts`); orqa sana bilan sotuv to'lovi endi sotuv sanasi bilan (`sale.service createSale` → `checkExpenseDate`, commit 71ec17e, jonlida); TX-1966 (9 000 000, Saloxiddin) o'chirildi (`delete-dds-tx.ts`, nusxa `backups/dds-delete-TX-1966-*.json`).

**15.12 kech — META KABINET ULANDI (MacBook'dan; egasi "Да, выкладывай"):** Target → Sozlamalar: kabinet `act_1668102034706957` (MacMobi Ads, USD, Page ID bo'sh — formalar solishtiruvi ishlamaydi), sinonim "Nursulu" → Nursuluv. Server deploy (commit'lar 4d85564 — arxiv/o'chirilgan reklamalar ham yuklanadi, nomlar insights'dan; 33487f8 — `/sync` avval saytdagi tokenni yuklaydi). 30 kun: 206 reklama; agentsiz $575 (Mirakhmedova $83 — egasi "bilmayman, qoldir"; qolgani boshqa loyihalar: rent, Madoras, usto 22 …). OCHIQ: CRON_SECRET Vercel'da yo'q; Page webhook (leadgen) saqlanmagan, ilova Live emas.
MacBook sozlandi: `~/Documents/finmodel`, Node/gh/vercel `~/.local/bin`, gh = lazizxon702, vercel = velarisperfum-9767 (client/server bog'langan, `.env.local` git'da yo'q). Deploy: `cd server && vercel --prod --yes`. Ikki kompyuter: ishdan oldin pull, keyin push.

**15.12 kech — DDS TAHRIRLASH + QO'SHIMCHA MEZONLAR JONLIDA; TX-1967/1970/1972 O'CHIRILDI; DEKABR QOLDIG'I (egasi "Ha, chiqar", keyin "zudlik bilan chiqar va push qil"):**
- Jonli bazaga `prisma db push` (ogohlantirishsiz: `DdsTransaction.extra Json?`, yangi `DdsCriterion`), server+klient deploy ("Aliased" ko'rildi), GitHub'ga push. TO'LIQ ZAXIRA OLINMADI: `backup-db-raw.ts` ikki marta Neon ulanishi uzilib to'xtadi (birinchisi 47 daqiqa osilib qoldi); egasi shoshirdi — faqat o'chirilgan yozuvlar nusxasi `backups/dds-1512-before-delete-2026-12-15T11-*.json`. Oxirgi to'liq zaxira: `db-raw-db-2026-12-14T21-28-38-064Z.json`.
- `scripts/delete-dds-1512.ts --apply --opening-cash=112901600` (BIR MARTALIK): TX-1967 (26 000 000 naqd, Umirzoq), TX-1970 (20 800 000 karta, Uzum; 8 chek bog'lanishi bilan) + storno TX-2000, TX-1972 (71 101 600) + storno TX-1999 MUTLAQ o'chirildi (naqd −26 000 000); dekabr oy boshi qoldig'i naqd = 112 901 600 (egasi "depozit puli" dedi — naqd deb olindi, karta/hisob-raqam 0). Natija: naqd −1 062 860 845, karta −330 268 160 (kirimlar hali qayta kiritilmagan).
- Tahrirlash: `PUT /api/dds/:id` (ADMIN/CFO, `editReason` ≥5 majburiy, AuditLog UPDATE eski/yangi), `GET /:id/edit-info`; doira `calculation.service.ts` `ddsEditScope` — FULL (qo'lda, bog'lanmagan: sana/hisob/summa/kategoriya/toifa/kim/izoh/mezon), CHECK (DEAL_CHECK/DEAL_ROUNDING: sana/hisob/izoh/mezon, summa chekdan), NOTE (bog'langan: izoh/mezon), BLOCKED (o'tkazma/storno); `ledger.updateDds` qoldiqni ko'chiradi, davr tekshiruvi.
- Mezonlar: `GET/POST /api/dds/criteria`, `PUT /criteria/:id` (ADMIN/CFO; o'chirilmaydi — nofaol), turi TEXT/NUMBER/SELECT/DATE, kirim/chiqim/ikkalasi, majburiy; `cleanDdsExtras`; POST/PUT `extra: {critId: qiymat}` → saqlanadi `[{id,name,value}]` (400 `EXTRA_RULE`). Klient: `DdsEditModal`, `DdsCriteriaModal`, `ExtraFields`, i18n `ddsEdit`. Testlar 561/561 (`tests/dds.edit.test.ts`); lokal brauzerda mezon qo'shish, majburiy blok, tahrir ko'rilgan; jonlida login qilib ko'rilmagan.
- Deploy: `npx vercel` endi 69.x yuklaydi (Node 22 talab) — ishlaydigani: `node %LOCALAPPDATA%\npm-cache\_npx\67eb4586ca667318\node_modules\vercel\dist\vc.js --prod --yes`.

**15.12 kech — MAISHIY TEXNIKA SKANER/PRIXOD'DA IMEI'SIZ (egasi; JONLIDA — server+klient deploy, commit d900999; bazaga yozilmaydi):** `inventory.routes.ts` `PUT /:id/receive` — chekdagi hech bir tovar `needsImei` bo'lmasa IMEI'siz IN_WAREHOUSE (telefon/aralash chekda IMEI majburiy); ro'yxatda `imeiRequired`; klient `BarcodeScannerModal` (IMEI maydoni ixtiyoriy, izoh `scanner.imeiOptional`). `productCatalog.ts` `NON_PHONE_WORDS` (пылесос, dazmol, televizor, macbook, watch, atir …) brend yozilgan bo'lsa ham telefon emas; `PHONE_WORDS` + хонор/самсунг/редми/titanium va Samsung model kodi (A07, А57, S26) — telefon; klient `PhoneSelector` ham shu. 10.12 dan PENDING 108 chek: 61 maishiy, 47 telefon, 1 aralash (#8643). Testlar 562/562; lokal API'da sinalgan. TX-1980 (04.12, karta 24 585 000, Omon; storno TX-2030) — egasi "o'chir" dedi, storno bilan birgami — javob kutilmoqda (`scripts/delete-dds-tx.ts --tx=`).

**21.12 kech — BIRLASHTIRISH (MUHIM):** 16–19.12 da BOSHQA SESSIYA (boshqa qurilma) GitHub'ga 25 commit push va deploy qilgan edi (fiksa/jarimalar, samaradorlik dashbordlari `/performance`, tovar tanlovi majburiy, "bitta qator = bitta tovar", DDS tahriri kengaytirilgan, Target so'm/$). Shu kompyuterdan 21.12 deploy ularni jonlidan o'chirib yubordi → `vercel promote` bilan 19.12 versiyasiga qaytarildi (egasi "Ha, qaytar") → merge 23c0bb2 (kelishmovchiliklar: calculation.service, productCatalog, AttendancePage, product.catalog test, delete-dds-tx — bizniki `scripts/delete-dds-tx-1612.ts` ga ko'chirildi) → testlar 588/588 → qayta deploy + push. SABOQ: deploy/push oldidan `git fetch` + `git log HEAD..origin/main`.
- Egasi "Erkin ish vaqti" tanladi (jarimali qat'iy tartib o'rniga): `fixDayPenalty` endi kech qolish/erta ketish jarimasiz — kunda ishlangan daqiqa va norma; `summarizeFix` jarimasi = OY bo'yicha yetishmagan soat × kunlik fiksa ÷ 7 soat (ortiqcha kun kamini yopadi; kelmagan kun = 7 soat kam; tasdiqlangan kech/erta arizasi — kun to'liq). Eski qoida `fixDayPenaltyStrict` (ishlatilmaydi). Fiksa ham shaxsiy grafikni ishlatmaydi. `deals.integration` testi 19.12 qoidasiga moslandi.

**21.12 — JONLIDA (egasi "Ha, chiqar"; server+klient deploy, bazaga sxema o'zgarishi yo'q; commit'lar 380a62a, 58da6e7):**
- **Erkin ish vaqti (egasi 19.12, "hammaga 7 soat"):** davomat endi 09:00–21:00 oynasi (AppSetting `rule.attWindowFrom/attWindowTo/attDailyHours`, Sozlamalarda); kech qolish/erta ketish YO'Q — "Keldim" holati `PRESENT` (share null); 09:00 dan oldingi vaqt sanalmaydi, "Ketdim" bosilmasa kun 21:00 da yopiladi, 21:00 dan keyin "Keldim" yo'q. `calculation.service.ts` `attendanceWindow`, `workedMinutes`, `dayCountsForNorm`, `attendanceBalance`, `formatHours`. Oy jadvali: katakda soat, `workedMinutes/normMinutes/balanceMinutes`, foiz (KPI) = ishladi/norma (≤100). Norma: dam olish/ruxsatli/kelajak kun kirmaydi, bugun — 21:00 dan keyin; kelmagan kun = 7 soat norma. `/day` tuzatishda `checkIn/checkOut` (SS:DD) va `PRESENT`. "Belgi qo'ymaganlar" xabari 21:00 dan keyin. HAMMAGA (operatorlar ham) — `Employee.workStart/workEnd` (15.12 shaxsiy grafik) endi ishlatilmaydi. TAXMIN: KPI soatdan (egasi javob bermagan). Dekabr 1-kundan hisoblanadi — belgisiz kunlar −7 soat. Testlar `attendance.integration` qayta yozildi.
- **Storno summalari (egasi: "kirim o'chirilsa obshidan kamaymayapti"):** `ledger.LIVE_DDS` (`stornedAt: null, stornoOfId: null`) — DDS `/summary`, P&L (`finances`), Balans, Fin model, oy xulosasi aylanmalaridan storno juftlari chiqariladi (kassa qoldig'i o'zgarmaydi). Test `dds.edit.test.ts`. Testlar 563/563.

**16.12 — 11 TA DDS YOZUVI MUTLAQ O'CHIRILDI (egasi qog'ozdagi ro'yxat rasmi + "shuni"; JONLI BAZAGA YOZILDI):** `scripts/delete-dds-tx.ts --tx=... --apply` (umumiy skript; endi DEAL_CHECK/DEAL_ROUNDING chek chiqimlarini ham o'chiradi), nusxa `backups/dds-delete-TX-1866_..._TX-1971-before-2026-12-16T07-33-24-325Z.json`, AuditLog DELETE. Kirimlar: TX-1980 (+storno TX-2030), TX-1985, TX-1986, TX-1987, TX-2017, TX-2018, TX-1971 (rasmda "TX-1871" — bazada yo'q, egasi TX-1971 ni tasdiqladi); chek chiqimlari: TX-1866 (#8638 7 600 000), TX-1876 (#8644 640 000), TX-1881 (#8649 3 075 000) — cheklar tasdiqlangan holda qoldi, chiqimsiz. Ta'sir: naqd +3 780 000, karta −32 000 000. Keyin: naqd −1 064 628 135, karta −398 853 160. To'liq zaxira olinmadi. TX-1980 savoli shu bilan yopildi.

**15.12 tun — SUHBAT YAKUNI:**
- Meta tokeni HALI saytga qo'yilmagan. Egasi tokenni bir necha bor chatga yubordi / Claude'dan kiritishni so'radi — RAD etildi (token kiritish taqiqlangan, skill bilan ham o'zgarmaydi). Chatga yuborilgan token OSHKOR — ishlatilmaydi; egasiga Revoke + yangi token aytildi. Egasi O'ZI qo'yadi: Savdo → Target → Sozlamalar → "Meta kalitlari" → Saqlash. Egasi "saqladim" desa — faqat tashqaridan/o'qib tekshirish (`meta.token_valid`, `lastSyncAt`, xarajat kelishi, agentga bog'lanish).
- Antigravity uchun prompt berildi (Vercel env `META_ACCESS_TOKEN` + qayta deploy; tokenni kodga yozmaslik). Vercel akkaunt emaili noma'lum (CLI: velarisperfum-9767 / team velaris8) — egasiga Gmail'da `from:vercel.com` qidirish aytildi.
- TZ Meta Ads tekshiruvi (egasiga aytildi): hamma funksiya bor; ochiq — token yo'q, `CRON_SECRET` yo'q (kechki 30 kunlik sinxron ishlamaydi), soatlik sinxron faqat sahifa ochilganda, webhook kalitlari yo'q, UTM bo'yicha avtomatik lid aniqlash va byudjet avto-taqsimlash qilinmagan.
- YANGI TAKLIF (egasi javob bermagan): CRM "Lidlar" (`/leads`, `LeadsPage.tsx`, eski `Lead` jadvali, jonlida 0 lid; AdLead ham 0) uchun kanban pipeline — Yangi → Bog'lanildi → Limit tekshirildi → Ofisga belgilandi → Chek urildi → ✅ Muvaffaqiyatli yopildi (chek tasdiqlansa avtomatik) / ❌ Bekor (sabab majburiy); ustunda soni+summa, sudrab o'tkazish, konversiya, Meta lidlari ham shu doskada, "Doska/Jadval" almashtirgich. Egasi "boshla" desa — qilinadi.

**15.12 kech — META KALITLARI SAYTDAN (egasida Vercel kirishi yo'q; JONLIDA — egasi "Ha, chiqar", server+klient deploy, bazaga sxema o'zgarishi yo'q; tashqaridan tekshirildi: /api/meta/secrets 401, klientda "Meta kalitlari"):** Target → Sozlamalar → "Meta kalitlari": admin kirish tokeni, App Secret, webhook so'zini o'zi qo'yadi; `PUT /api/meta/secrets {kind, value}` (ADMIN), bazada AppSetting `meta_secret.<tur>` AES-256-GCM (kalit JWT_SECRET dan) — JWT_SECRET o'zgarsa qayta kiritiladi; javob/jurnalda faqat oxirgi 4 belgi; env (Vercel) bo'lsa env ustun; token saqlanganda darhol `debug_token` bilan tekshiriladi. `metaApi.loadMetaSecrets` (60 s kesh). Spravochnik `/settings` ro'yxati `meta_secret.*` ni ko'rsatmaydi. Testlar 555/555. Vercel akkaunti (CLI): velarisperfum-9767. Tokenni Claude O'ZI kiritmaydi — egasi qo'yadi; eski (chatga chiqqan) token ishlatilmaydi.
**15.12 — TZ META ADS (TARGET) JONLIDA (egasi "tz dg hammasini bir boshla", keyin "Ha, chiqar"; Claude Docs `4jfot87AuLQq8GYERuoKHY` "ТЗ: таргет Meta Ads по агентам Жахонгира"). Zaxira `backups/db-raw-db-2026-12-14T21-28-38-064Z.json` (219 MB), jonli `prisma db push --accept-data-loss` (faqat `Deal.leadId` unique ogohlantirishi), server+klient deploy ("Aliased" ko'rildi); jonlida yo'llar 401/403, klient to'plamida /api/meta/* bor; login qilib ICHIDAN ko'rilmagan. META_ACCESS_TOKEN / META_APP_SECRET / META_VERIFY_TOKEN / CRON_SECRET Vercel'da HALI YO'Q — egasi kiritadi; tokensiz xarajat kelmaydi, faqat lid↔chek ishlaydi. Push qilinmagan:**
- Sxema (faqat qo'shimcha; lokal bazaga `db push --accept-data-loss` — yangi bo'sh ustun `Deal.leadId` unique ogohlantirishi): `MetaAccount`, `MetaCampaign` (splitMode NONE/LEADS/EQUAL/MANUAL, splitAgents, splitShares), `MetaAd` (agentId, bindMode MANUAL/NAME/NONE), `MetaInsightDaily` (@@id ymd+adId), `FxRate` (ymd+currency, CBU/MANUAL), `AdLead` (eski `Lead` jadvaliga TEGILMAGAN — alohida), `AdLeadStatusLog`; `Deal.leadId @unique`, `Deal.clientSource` (META/OWN/REFERRAL/OTHER).
- Qoidalar `calculation.service.ts` oxirida: `normalizeLeadPhone` (998XXXXXXXXX), `matchAgentByName` (JAH_<Agent>_..., personNameKey, sinonimlar), `splitSpend` (jami saqlanadi), `metaLeadCount`, `pickLeadForDeal` (telefon, 30 kun oynasi, oxirgi lid), `isAdSuccessDeal` (APPROVED + SOLD/MONEY_RECEIVED; Rebus/Iman — tasdiq yetarli), `autoLeadStatus`, `adLeadStatusProblem`, `adMetrics` (TZ formulalari), `lastDaysAbove`.
- `services/metaApi.ts` (Graph API; token faqat env `META_ACCESS_TOKEN`, versiya AppSetting `meta.graph_version`, standart v24.0; CBU kursi; webhook imzosi; Conversions API), `services/meta.service.ts` (sozlamalar `meta.*`, kirish doirasi `metaScopeFor`: ADMIN hammasi; COO/CFO/MANAGER/VIEWER raqamlar, ism/telefon yashirin; AGENT shu agentlik — hammasi; OPERATOR — o'zi; sinxronlash `runMetaSync`/`maybeRunMetaSync` — hisobot ochilganda soatiga 3 kun, kuniga bir marta 30 kun + formalar solishtiruvi; lid qabul, dubl, lid↔chek `linkDealToLead`, `relinkRecent`, ertalab 09:00 dan keyin ogohlantirishlar, token muddati), `services/metaReport.service.ts` (`buildAdReport` — agentlar, kunlar, reklamalar, yo'qotishlar; rejim lid/chek sanasi).
- Yo'llar `/api/meta` (`routes/meta.routes.ts`): ochiq `GET/POST /webhook` (META_VERIFY_TOKEN, META_APP_SECRET), `GET /cron` (CRON_SECRET; `server/vercel.json` crons 23:00 UTC); summary/agent/ads/losses/leads (+xlsx), lidlar CRUD, admin sozlamalari. `app.ts` — webhook uchun rawBody. Chek: `deals.routes.ts` POST/PUT `clientSource`, `leadId` (400 `CLIENT_SOURCE`), saqlangach/tasdiq/rad'da `linkDealToLead`; `DEAL_INCLUDE.lead`.
- Klient: `DealFormModal` "Mijoz manbai" + lid tanlash; `DealsPage` `?newDealFromLead=&name=&phone=`; Target bo'limi (yordamchi agent).
- Testlar `tests/meta.ads.test.ts` (TZ misoli 1 200 000 → CPL 20 000 … ROMI 650% — o'tdi), `tests/meta.routes.test.ts`; jami 554/554. Lokal brauzerda (vaqtinchalik namuna ma'lumot bilan, keyin o'chirildi) ko'rilgan: Agentlar jadvali, agent kartochkasi, Lidlar, "Chek yaratish" → forma (manba Meta, lid tanlangan), Sozlamalar. Saqlash (POST) UI'dan bosilmagan; haqiqiy Meta API bilan SINALMAGAN (token yo'q).
- Bir agentlikda bir odamning ikki yozuvi ("Gulnur"/"Гулнур") bo'lsa — nom bo'yicha bog'lashda faol + logini bor + lotincha yozuv tanlanadi (`loadMetaAgents` priority).
- JONLIGA TARTIB: zaxira → `prisma db push --accept-data-loss` → server+klient deploy → egasi: Business Manager'da ESKI tokenni bekor qilish (chatga yuborilgan), yangi system user tokeni (ads_read, leads_retrieval) → Vercel server env `META_ACCESS_TOKEN`; webhook uchun `META_APP_SECRET`, `META_VERIFY_TOKEN`; ixtiyoriy `CRON_SECRET`; Target → Sozlamalar: kabinet (act_ raqami, sahifa ID), Pixel/Dataset ID (Conversions API). Egasi 15.12: reklama puli KOMPANIYA hisobidan (agent ulushidan ayrilmaydi; "reklamadan keyingi foyda" = kompaniya foydasi − xarajat — kodda shunday). OCHIQ: kabinet bitta/bir nechta; hozirgi reklama nomlari.

**15.12 tun — OPERATORLARNING SHAXSIY ISH VAQTI (egasi "Ha, chiqar"; JONLIDA — zaxira `backups/db-raw-db-2026-12-14T20-34-29-980Z.json`, `prisma db push` (ogohlantirishsiz, `Employee.workStart/workEnd`), server+klient deploy, commit'lar fcbc124, cf1d258; jonlida login qilib ko'rilmagan):**
`calculation.service.ts` `rulesForEmployee` (shaxsiy boshlanish: o'z vaqtida = start, 50% = +15 daq, Kelmadi = +2 soat, "Keldim" ochiladi = −2 soat, ops xabari = +5 daq — umumiy Sozlamalardagi farqlar suriladi; tugash = "Ketdim" vaqti; bo'sh — umumiy), `cleanWorkTime`, `workHoursProblem`; `attendance.routes.ts` hamma joyda shaxsiy qoida, `dailyJob` xabari har navbat vaqtida (AppSetting `att_notify_ymd` = "YYYY-MM-DD|SS:DD"); Xodimlar sahifasida "Ish vaqti". Testlar 537/537.
`scripts/apply-operator-schedule-1412.ts --pick="Iroda=Iroda2,Nusuluv=nursuluv,Sevinch=Sevinch2" --apply` YOZILDI (BIR MARTALIK; oldingi qiymatlar `backups/operator-schedule-before-2026-12-14T20-36-34-734Z.json`): 10 Jahongir operatori — Muborak, Iroda 13–20 (dam yakshanba); Nazokat 15–21, Muyassar, Shahlo 13–20 (shanba); Nursuluv 11–18, Shaxzoda 10–18 (juma); Xosila 13–20 (dushanba); Gulnur 16–21, Sevinch 13–20 (seshanba). Egasi: grafikdagi Iroda/Sevinch — Jahongirniki (Davlatbekdagi emas), "Nusuluv" = Nursuluv. Oldingi belgilar qayta hisoblanmagan.
DDS: "Qaysi qarz qaytarilmoqda" yorlig'iga "(ixtiyoriy)" qo'shildi (maydon 14.12 dan beri majburiy emas; egasi yana so'radi — ehtimol eski sahifa).

**14.12 kech — TX-1931 → SHAXZODGA AGENT TO'LOVI (egasi "Ha, yoz"; JONLI BAZAGA YOZILDI):** #8649 (Shaxzod) cheki 3 575 000 → 3 250 000 tuzatilganda sayt farqni "Yaxlitlash farqi" KIRIM qilgan edi (TX-1931); aslida 325 000 Shaxzodga agent ulushi bo'lib berilgan. `scripts/fix-tx1931-shaxzod-1412.ts --apply` (BIR MARTALIK): TX-1931 → CHIQIM 325 000 "Agentlarga to'lov" (Shaxzod, DdsLink AGENT #8649), TX-1881 (chek chiqimi) 3 575 000 → 3 250 000; naqd −325 000. Nusxa `backups/tx1931-before-2026-12-14T12-24-49-755Z.json` (to'liq zaxira olinmadi — faqat shu yozuvlar). #8649 agent ulushi 500 000: to'langan 325 000, qoldiq 175 000.
  **Keyin (14.12 kech, egasi "Ha, yoz"; JONLI BAZAGA YOZILDI):** egasi chekda mijozga summani 3 075 000 qildi (diskont 38,5%, chekda agent ulushi 675 000) → sayt TX-1960 "Yaxlitlash farqi" kirimi 175 000 yaratdi. `scripts/fix-8649-agent500-1412.ts --apply` (BIR MARTALIK): TX-1881 → 3 075 000, TX-1931 (agent to'lovi) → 500 000, TX-1960 o'chirildi; naqd −175 000; kassadan jami 3 575 000. Nusxa `backups/deal8649-before-2026-12-14T14-28-19-359Z.json`. Keyin egasi "Ha, tushir": `scripts/set-8649-agent-pct-1412.ts --apply` (#8649 `agentPctOverride` = 0.10) + `recalc-deals.ts --deal=8649 --apply --skip-store-ledger` (yangi filtr `--deal=`): agent 675 000 → 500 000 (to'liq to'langan), foyda 452 500 → 627 500; qayta dry-run 0, do'kon daftari 0. Chek yana tahrirlansa sayt yaxlitlash qatorini qayta yaratishi mumkin.

**14.12 kech — "BIZGA QARZ QAYTARILDI" KARTOCHKASIZ (egasi "Ha, chiqar"; JONLIDA — server+klient deploy, commit 023469b):** Saloxiddin (BUYER, qarz kartochkasi yo'q) kirimi saqlanmadi. Endi `planDebtRepayment` kartochka tanlanmasa bog'lamaydi, `needsReview` "Qarz kartochkasiz qaytarish — moliyachi tasdiqlaydi"; formada maydon majburiy emas. Testlar 529/529. Saloxiddin pulini qaysi tovar uchun bergani noma'lum (#8157/#8270 konditsionerlar EMAS — egasi).
**14.12 kech — SOTUVDA CHEKNI BO'LISH XATOSI TUZATILDI (egasi "Ha, chiqar"; JONLIDA — server deploy, commit 900fcb3):** egasi tovarlarning bir qismini sotmoqchi bo'lganda "Sotuvni qayd qilishda xatolik" (Vercel log: P2002 `contractNumber` — `dealSplit.service.ts` yangi chekka asl shartnoma raqamini ko'chirardi, u 23.11 dan noyob). Endi ajratilgan chekka `"<raqam> (№<yangi chek>)"`. Test `tests/deal.split.integration.test.ts`; 529/529. Jonli loglar: `npx vercel logs -n 300 --json` (server papkasidan, faqat oxirgi 30 daqiqa saqlanadi).

**14.12 kech — PROVAYDER TO'LOVI FORMASI (egasi "Да, выложи"; JONLIDA — server+klient deploy, commit 5fdd29a; bazaga sxema o'zgarishi YO'Q; jonlida login qilib ko'rilmagan; push qilinmagan):**
egasi: Rebus ro'yxatida Novza RB / Imanum cheklari yo'q edi (spravochnikda Novza RB → "Iman" kontragenti, umumiy Imanum qoidasi); Rebus foizi spravochnikda 87%, egasi jadvalida 84%. Egasi: "faqat shu safar, spravochnikni o'zgartirma, foizni formada yozay".
- `incomeLink.service.ts`: `parseOverridePct` (84 / 0,84), `withOverridePct`; `planDealLinks({ overridePct, otherDeals })` — foiz berilsa yopilgan cheklarga `shareScheme PERCENT, shareValue, shareAmount = limit × foiz, shareCounterparty = kontragent` yoziladi (`LinkPlan.shareLock`, `applyLinksInTx`); Deal.profit QAYTA HISOBLANMAYDI; storno bu yozuvni qaytarmaydi.
  `providerDeals({ anyCounterparty })`, `linkOptions(..., { otherDeals })` — boshqa kontragent cheklari `foreign` + `payer` belgisi bilan; `rbStoreNames`, `withSubtypeStores` — kichik turda tanlangan "... RB" do'konlari cheklari ro'yxatga kiradi.
- `calculation.service.ts`: `splitSubtypes`, `isRbStoreName`; `incomeProblem({ extraSubtypes })` — kichik tur bir nechta ("Rebus, Novza RB"), RB do'konlari faqat PROVIDER_RETURN da; `incomeCategoryFor` — birinchi kichik tur bo'yicha.
- Yo'llar: `GET /income-meta` (PROVIDER_RETURN subtypes + faol RB do'konlari, `multi: true`), `GET /link-options?subtype=&others=1`, POST `/` `returnPct`, `otherDeals`. Klient `DdsFormModal.tsx` (kichik tur tugmalari, foiz maydoni, galochka), `DealChecklist.tsx` (balandlik chegarasi olib tashlandi — hamma cheklar ochiq).
- Kontragent BITTA qoldi (pulni kim yubordi); egasi "kontragentda ham bir nechta" degan — kichik tur/galochka bilan hal qilindi, kerak bo'lsa qayta so'raydi. Testlar 527/527; lokal brauzerda ko'rilgan (saqlash bosilmagan — test bilan sinalgan).
- O'qish skripti: `scripts/report-counterparty-link-deals.ts "<kontragent>"` — formada qaysi cheklar chiqadi va nega chiqmaydi.
- **Keyin (14.12 kech, egasi "Да, выложи"; JONLIDA, commit 94ea667):** egasi "Iman kirmayapti, kichik tur va kontragentda bir nechta tanlay olmayman" — kontragent ham TUGMALAR (PROVIDER_RETURN / CASH_FOR_GOODS, `multiCounterparty`): birinchisi pulni yuborgan (`counterpartyId`), qolganlari `extraCounterpartyIds` (link-options `extraCp=`), `sourcePerson` = "Rebus + Iman";
  kichik turda provayder-kontragent nomi (Iman) tanlansa uning cheklari ham kiradi; `incomeLink.linkPoolFor` (RB do'konlari + kichik turdagi kontragentlar + qo'shimcha kontragentlar, `withExtraNames`). Kichik tur endi HAMMA turlarda bir nechta. Hisobotlar "kontragent bo'yicha" faqat asosiy kontragentni ko'radi. Testlar 528/528.
  "Kontragent BITTA qoldi" degan yuqoridagi gap shu bilan ESKIRGAN.

**14.12 kech — TOVAR KUTISH HISOBOTI VA PUL DO'KONLARI (egasi; YANGI SUHBAT SHU YERDAN):** egasi: "Novza RB, Alif RB, Split RB, Novza, Umida, Trust, Iman — shulardan tovar kelmaydi"; jadvaldan AIDA OPA, Uzum, Variant RB ham kerak emas. Hisobot `scripts/report-awaiting-goods-xlsx.ts <fayl> [--from=YYYY-MM-DD] [--exclude="A,B"] [--all-dates="Маргилон Медиа парк"]` (har tovar alohida qator, tovar bo'yicha yig'ma). Oxirgi jadval (10.12 dan + Marg'ilon hammasi): Google Sheets `1j8_tFEunQsOjMn6a3XQ9lwcngTzgjzun2mNLuMCYD30`.
  Shu 7 do'konning dekabr cheklari (108 ta) `money-stores-to-received-1412.ts` bilan "Pul tushdi" qilingan edi (faqat holat; foyda qayta hisoblanmadi — aks holda yangi sxema ~51 mln kamaytirardi), keyin egasi "Ha, qaytar" → `revert-money-stores-1412.ts --apply` HAMMASINI "Kutilmoqda"ga qaytardi (zaxira `backups/money-stores-before-1412.json`). Egasi keyin "12.12 ni qaytar kutilmoqdaga" dedi — OCHIQ SAVOL: qolgan 95 tasi (12.12 dan boshqa kunlar) yana "Pul tushdi" bo'lsinmi? Javob yo'q. Foyda 198 708 805 o'zgarmagan.
**14.12 — MEDIA PARK GORKIY (egasi "dekabr oy o'ziniki [omborga], 11 oyniki sotilganga"; JONLI BAZAGA YOZILDI):** `scripts/gorkiy-to-warehouse-1412.ts --apply` (BIR MARTALIK; to'liq zaxira egasi to'xtatgani uchun olinmadi — 43 chekning oldingi holati `backups/gorkiy-deals-before-1412-2026-12-14T05-57-11-133Z.json`): 12.12 gacha PENDING 27 chek — noyabrniki 9 ta (#8259–#8328) → SOLD (sotuv/xaridor/narx YO'Q, foyda o'zgarmadi), dekabrniki 18 ta (#8386–#8639) → IN_WAREHOUSE. #3580, #3583 (MONEY_RECEIVED) tegilmagan.
**13.12 kech — TZ «прибыль по чекам» JONLIDA (egasi "Ha, chiqar"): zaxira `backups/db-raw-db-2026-12-13T11-03-15-550Z.json`, `prisma db push` (ogohlantirishsiz), server+klient deploy (commit 13e5273), `apply-profit-tz-1312.ts --apply` YOZILDI (26 sxema, Hamroh/Birzum, Asadbek/Nazirbek agent foizi, Qodir aka nofaol, umirzoq/Umarzoq/izzat → "Умирзок"; qayta dry-run 0). Qayta hisob `recalc-deals --from=2026-11-01 --rescheme` faqat DRY-RUN (`backups/recalc-share-schemes-dryrun.txt`: 732 chek, kompaniya foydasi 1 052 272 385 → 902 917 440, agent 260 161 439 → 259 248 179) — --apply egasining "Ha"sini kutadi. Jonlida login qilib ko'rilmagan.**
**13.12 tun — QAYTA HISOB TO'XTATILDI (egasi "buni toxtt", keyin "uni qilishing shartmas"):** `recalc-deals --rescheme --apply` 507/~732 chekni yozib to'xtatildi (sana tartibida; 11.12 dan keyingilar eski hisobda) — DAVOM ETTIRILMAYDI, orqaga ham qaytarilmagan. Saqlangan foyda aralash. Tuzatish (JONLIDA, server deploy, commit 205ebcc): sxemasi yozilmagan chekda to'lovchi va D spravochnikdan o'sha zahoti (`providerDeals`, `moneyViewsFor`, `profitReport`); avtotestda sxemalar/agent foizi faqat `SHARE_SCHEMES=on`, nofaol do'kon tekshiruvi `INACTIVE_CHECK=on` bilan.
**13.12 — TZ (Claude Docs `YCHJ1Mh8FCMBRGDrxGDZsr`) tafsiloti:**
- Sxema (faqat qo'shimcha): `Deal.shareScheme/shareValue/shareAmount/shareEstimated/shareCounterparty/sharePayDays/daftarShareAmount/agentPctOverride/moneyClosedAt/moneyCloseNote`, `Buyer.type/debtLimit/payDays/isActive`, yangi `ProviderScheme`, `AgentRate`.
- Qoida `calculation.service.ts` (oxiri): `resolveShareScheme`, `calcShareAmount` (PERCENT L×v, MINUS L×(1−v), GOODS sotuv narxi / sotilguncha L "baho", DAFTAR; sxema yo'q → D=L), `resolveAgentRate`, `dealMoneyView`, `dealMargin`, `allocateOldestFirst`, `similarNames`. Foyda = D − K − A (Qodir aka — eski usul). Chekka sxema "muhrlanadi" (`lockedSchemeOf`); qoida o'zgarsa eski cheklar qayta hisoblanmaydi.
- Kirim: provayder to'lovi — cheklar tanlanadi, kam bo'lsa eng eski chekdan, ko'p bo'lsa ortig'i kontragent avansi, cheksiz — faqat izoh bilan avans; AMOUNT_DIFF olib tashlandi; `/api/dds/advances`, `/advances/allocate`. Agentga to'lov: DDS chiqim `agentPayout` → DdsLink kind AGENT, `/api/dds/agent-deals` (`agentPayout.service.ts`), qoldiqdan ko'p/ikki marta — blok. `INCOME_LINK_START_YMD` endi 2026-11-01.
- Yo'llar: `/api/share-schemes` (+ `/agent-rates`, tarix; tahrir ADMIN/CFO), `/api/deals/:id/money-close`, deals `money`/`margin` (`profitRules.service.ts moneyViewsFor`), nofaol do'kon/provayderga chek yo'q (INACTIVE_PARTNER), `/api/inventory/unsold?days=7`, xaridor: `/buyers/similar`, `/buyers/:id/merge`, sotuvda xaridor faqat spravochnikdan (BUYER_UNKNOWN/BUYER_SIMILAR; avtotestda BUYER_CHECK=on). Hisobotlar `/api/income-reports/deal-profit | expected-incomes | expected-expenses` (`profitReport.service.ts`). P&L: "Hamkor bonusi"/"Trust 16%" qatorlari olib tashlandi, kassada yalpi/sof qo'shildi.
- Klient (yordamchi agentlar): DDS formada chek ro'yxati/avans/agent to'lovi, Kirim hisobotlarida 3 yangi tab, chek kartochkasida "Pul holati", Sotuvda BuyerPicker + marja + "Sotilmagan 7+ kun", Spravochnikda Sxemalar / Agent foizlari / xaridor birlashtirish.
- Testlar 525/525 (`tests/share.scheme.test.ts`, `tests/profit.tz.integration.test.ts`); lokal brauzerda Sxemalar va chek kartochkasi ko'rilgan; POST'lar (kirim/agent to'lovi/avans) UI'dan bosib sinalmagan.
- JONLIGA TARTIB: zaxira → `prisma db push` → server+klient deploy → `scripts/apply-profit-tz-1312.ts` dry-run/--apply (sxemalar, Hamroh/Birzum kontragent, Asadbek/Nazirbek dekabr Trust 10% Uzum 7%, Qodir aka + Green Bazar nofaol, umirzoq/Umarzoq/izzat → "Умирзок") → `recalc-deals.ts --from=2026-11-01 --rescheme` dry-run (было/стало) → egasi "Ha" → `--apply --skip-store-ledger`.
- OCHIQ: Trust daftari hamon TO'LIQ limit (TZ: limit − 1.5%) — egasidan so'rash; Daftar cheklari endi sotilguncha D=L baho bilan foyda ko'rsatadi; Birzum cheklari zararga chiqishi mumkin (A > 5%); CFO tasdiqlangan chekda agent foizini o'zgartira olmaydi (faqat admin); #8157/#8270 Saloxiddin sotuvi, Gorkiy → Omon, #8549 — qo'lda; eski agent to'lovlari cheklarga bog'lanmagan.

**Ish uslubi (o'zgarmagan):** egasi texnik emas — qisqa, sodda o'zbekcha; savol oynasi (AskUserQuestion) ishlatilmaydi; jonli yozish/deploy/push — faqat aniq "Ha"/"chiqar"/"push qil" bilan; tartib: zaxira → dry-run → "Ha" → yozish → qayta tekshiruv → deploy → CLAUDE.md → commit. Egasining qisqa/noaniq javobi ("kerak", "ha") qaysi savolga ekanini aniqlab ol. Git Bash'da npx yo'q (node node_modules/... bilan); deploy PowerShell'da `npx vercel --prod --yes` (server, keyin client), "Aliased" qatorini ko'r.

**12.12 kech — SAVDO ↔ MOLIYA (10–11.12) JONLI BAZADA TUZATILDI (egasi "qolgani to'g'ri … DDS'ni to'g'rila"):** zaxira `backups/db-raw-db-2026-12-12T15-45-07-615Z.json`, `scripts/fix-dds-1012-1112.ts --apply` (BIR MARTALIK; natija `backups/fix-dds-1012-1112-apply.txt`):
#8549 chek chiqimi TX-1893 8 250 000 (naqd — TAXMIN, egasi hisobni aytmagan); o'chirilgan #8550/#8602 chiqimlari TX-1754, TX-1825 o'chirildi; storno qilingan TX-1784 va uning storno yozuvi TX-1849 o'chirildi; #8617 farq 40 860 (TX-1894, "Yaxlitlash farqi");
TX-1771, TX-1787 → modda "Tushum"; TX-1775 (131 680 000) → "Xasan" (OPEX). Naqd −5 562 910. Tekshiruv: 10.12 va 11.12 da tasdiqlangan cheklar = moliyadagi chek chiqimi (farq 0).
**12.12 — KOD JONLIDA (egasi "Ha, chiqar"; server+klient deploy 12.12 kech, bazaga sxema o'zgarishi yo'q; testlar 511/511, lokal brauzerda ko'rilgan; jonlida login qilib ko'rilmagan; push qilinmagan):** chek o'chirilsa DDS chiqimi ham o'chadi (`ledger.removeCheckExpensesInTx`; `keepExpense` — pul berilgan bo'lsa qoladi); tasdiqlangan chekda mijozga summa o'zgarsa farq "Yaxlitlash farqi" qatori (`adjustCheckExpenseInTx`); admin yangi chekda "Rasxodga qo'shish" sukut bo'yicha yoqiq, o'chirsa `noExpenseReason` majburiy (400 `NO_EXPENSE_REASON`, avtotestda `NO_EXPENSE_CHECK=on`); provayder kirimida chek tanlash IXTIYORIY (bog'lanmasa tasdiqqa tushadi).
**12.12 tun — ASOS FAYLI (skrin) FAQAT BANK KARTASIGA KIRIMDA (egasi; JONLIDA — server+klient deploy, commit acb2502):** `incomeLink.proofRequired` = account BANK_CARD (naqd — summasidan qat'i nazar, hisob-raqam — so'ralmaydi); forma maydoni ham faqat kartada ko'rinadi. Bu 11.12 dagi "naqd bo'lmagan har qanday kirim yoki ≥10 mln" qoidasini ALMASHTIRADI.
**12.12 tun — 01–10.12 KIRIMLARI O'CHIRILDI (egasi "nimaga o'chirmading" — buyruq; JONLI BAZAGA YOZILDI):** zaxira `backups/db-raw-db-2026-12-12T16-10-26-236Z.json`, `scripts/delete-dec-incomes-0110.ts --apply` (BIR MARTALIK; natija `backups/delete-dec-incomes-apply.txt`): 40 ta qo'lda kirim 1 344 187 600 (naqd 830 902 600, karta 513 285 000) + TX-1502 ning storno yozuvi TX-1891 (92 400 000 chiqim). Qoldi: TX-1578, TX-1624. Ichida TX-1851 (71 101 600 "kassdagi pul") ham bor edi. Dekabr qoldig'i endi: naqd −1 315 488 665, karta −378 557 690, hisob-raqam 0 — egasi kirimlarni va oy boshidagi qoldiqni qayta kiritadi. Ro'yxat skripti `scripts/report-dec-cash-and-incomes.ts` (Sheets `1tnsmED4Ngkr3eAvIwSxR0I2uH0Q1utaXssYzTbsB25s` — o'chirishdan OLDINGI ro'yxat).
Hisobot skripti: `scripts/report-operator-rating-xlsx.ts <xlsx> <dan> <gacha>` — operatorlar reytingi (10–12.12: Google Sheets `1pKHc-0H_RKtBTG3Ljh_cCA4k8tXy2aRSkpSwzO6IcEU`). DDS ierarxik kategoriyalari — alohida sessiyada boshlangan, to'xtatilgan.

## >>> 26.11.2026 kech holati (tarix) <<<
**Holat:** hamma kod JONLIDA va GitHub'da (`main`, oxirgi push 26.11 — commit f064aab; undan keyin faqat lokal commit'lar: Denov hisobot skripti va shu CLAUDE.md).
Pastdagi bandlar sana bo'yicha tarix (yangisi tepada); ziddiyat bo'lsa YANGI sanali band ustun. 23.11 bandidagi "push qilinmagan" va "juftlik tekshiruvi O'CHIQ" degan yozuvlar ESKIRGAN (push qilingan, tekshiruv YOQILGAN).

**23–26.11 da jonliga chiqqanlar (tafsiloti pastda):** registrator xatolariga qarshi 9 blok (diskont chegarasi, majburiy maydonlar, IMEI, hujjatlar, faktik summa, tarix, Nazorat sahifasi, sverka);
#8171/#8113/#8194 → Trust; Qodir aka qoldig'i 9 537 960 ga tenglashtirildi; do'konlar tozalandi (9 ta yashirildi, 3 tasi qayta nomlandi) va provayder → do'kon filtri;
Yandex Split (agentga 0, agent/operator Apple, do'kon Split RB); agentlikka xos foiz (Shaxzod); spravochnikda provayderga do'kon biriktirish.

**Egasiga yuborilgan hisobotlar (23–26.11):** Novza va Rebus tovarlari — Google Sheets `1s2q1IarpFoqHyoOagX4E7VvEj8dWwAUlMXg4grNA86s` (`scripts/report-novza-rebus-xlsx.ts`);
23.11 holati — fayl `backups/holat-2311.xlsx` (`scripts/report-holat-2311-xlsx.ts`; Drive'ga sig'madi — create_file'da fayl havolasini `sha256:<hash>:<yo'l>` ishlat, base64 matn emas);
Denov hamma cheklari — Google Sheets `1ihQbuc5bw3k2zoH-kCw2GUHr1tHpvKitwzah3AwYB_Q` (`scripts/report-store-deals-xlsx.ts <fayl> --store=Denov`, istalgan do'kon uchun ishlaydi).

**EGASIDAN JAVOB KUTILAYOTGANLAR (26.11):**
1. **Samsung:** egasi "Samsung'lar hammasi kelgan, omborda qolmagan" dedi. Saytda 48 ta Samsung cheki (65 dona, tannarx 336 991 100) hali Kutilmoqda/Omborda/Sotib olish kerak holatida — yopish uchun kimga va qanchaga sotilgani kerak (jadval `holat-2311.xlsx` "Samsung — yopish kerak" varag'i). #8173 va #8188 da bir xil IMEI 352857626165283.
2. **10.11 sverka:** egasi "10.11 da 7 tadan ko'p chek bo'lishi kerak" dedi. Saytda 7 ta (jadvaldagi 5 ta + #8222, #8223), "Фин модел" jadvalining hamma varaqlarida 5 ta. #3714–#3724 (11 ta) 10.11 kuni kiritilgan, sanasi 09.11 — ehtimol aslida 10.11. Egasidan manba so'ralgan.
3. **09.11:** jadvalda #3699, #3702, #3703 (Novza/Birzum) bor, saytda yo'q (ilgari o'chirilgan) — qaytarilsinmi, javob yo'q.
4. Split RB do'kon daftarida "bizga qarzdor" bo'lib yoziladi — to'g'rimi.
5. Ro'yxatda yo'q provayderlar (Variant, Paylater, Payme, Infin, 6 oylik Alif, Alif nasiya, Birzum, Tbc) — hamma faol do'konlar bilan; cheklansinmi.
6. Haqiqiy Trust Excel vipiskasi bilan sverka sinalmagan — namuna kerak.
7. Denov: 16 chekdan 12 tasida tovar nomi yo'q, #3644 "Sotildi" lekin narxsiz (daftar foydasi 0).
8. 21.11 ro'yxatidagi eski savollar (pastda) — hali ochiq.

**Ish uslubi (23–26.11 saboqlari):** egasi savol oynasini (AskUserQuestion) rad etdi — oddiy qarorni o'zing qil, tushuntir, jonli yozishdan oldin "Ha" so'ra;
deploy buyrug'ini avtomatik ruxsat tizimi to'xtatsa — egasidan aniq "chiqar" so'raladi; Neon birinchi ulanishda "Can't reach" beradi — 5–6 marta qayta urin;
jonli yozish tartibi: zaxira (`backup-db-raw.ts`) → dry-run → egasi "ha" → `--apply` → qayta dry-run 0 → deploy → CLAUDE.md → commit → egasi so'rasa push.
Sheets bitim sinxronlashi O'CHIQ (ustunni tartib raqami bilan o'qiydi); jadvalni tekshirish kerak bo'lsa — eksport xlsx'ni yuklab, ustunlarni SARLAVHA bo'yicha o'qi (export?format=xlsx ochiq ishlaydi).


## >>> 01.12 kech — HAMMASI JONLIDA (egasi "ha" dedi): yangi dizayn (ko'k), 6 bo'limli menyu, TZ 1-bosqich (davrlar, tuzilma, davomat, vazifalar)
Zaxira `backups/db-raw-db-2026-12-01T09-02-38-568Z.json` (47 MB); jonli bazaga `prisma db push --accept-data-loss` (faqat qo'shimcha; ogohlantirish — yangi bo'sh ustunlardagi unique: `Employee.userId`, `Task.autoKey`);
server va klient deploy qilindi (yangi API yo'llari 401 qaytaradi, klient to'plamida `fm-board` va yangi yo'llar bor — tekshirildi). Lokal commit qilingan, GitHub'ga PUSH QILINMAGAN.
**Jonlida login qilib ko'rilmagan** (parol kiritish taqiqlangan). Deploydan keyin darhol kuchga kirgan: noyabr "Tekshiruvda" (noyabrga faqat ADMIN/CFO, sabab bilan), avto-vazifalar va eslatmalar (Vazifalar sahifasi ochilganda).
**Egasi qilishi kerak (bir marta):** Sozlamalar → ofis IP ("Hozirgi IP ni qo'shish" tugmasi ofisdan bosiladi) → saqlash; Xodimlar → "Boshlang'ich tuzilmani to'ldirish" + har xodimga login biriktirish (operatorlar avtomatik bog'lanadi; COO rolidagi login bo'lmasa ops xabarlari adminlarga ketadi);
Vazifalar → Shablonlar → "Boshlang'ich to'plamni qo'shish"; noyabr solishtirilgach Davrlar → "Davrni yopish". Pastdagi bandlardagi "FAQAT LOKALDA / jonliga chiqmagan" yozuvlari shu bilan ESKIRGAN.

**01.12 kech — xodimlar ro'yxati (egasi buyrug'i; JONLI BAZAGA YOZILDI):** zaxira `backups/db-raw-db-2026-12-01T11-02-54-453Z.json`, `scripts/apply-staff-0112.ts --apply` (BIR MARTALIK):
Jahongir agent loginining 17 FAOL operatori "Call-markaz operatori" bo'lib qo'shildi (har biri o'z loginiga bog'langan, rahbari hali YO'Q — "Jahongir" xodim yozuvi yaratilmagan; nofaol 4 login — Nargiza, Sitora, Xasan, eski Xosila — qo'shilmadi);
eski "Sobirjonov Lazizxon" (Finans menejer; bog'liq yozuvi yo'q edi) o'chirildi. O'qish: `scripts/report-staff-live.ts`. Egasi hali "Boshlang'ich tuzilmani to'ldirish"ni bosmagan (bossa operatorlar takrorlanmaydi, lekin rahbarlari bo'sh qoladi — qo'lda biriktiriladi).

**01.12 kech — boshqa agentlar operatorlari ham xodim (egasi "Ha, qo'sh"; JONLI BAZAGA YOZILDI):** zaxira `backups/db-raw-db-2026-12-01T11-07-34-820Z.json`, `scripts/apply-staff-operators-0112.ts --apply` (BIR MARTALIK):
50 faol operator logini (Asadbek 19, Nazirbek 19, Davlatbek 9, Farida 3) — lavozim "Operator", bo'lim "<Agent> jamoasi", o'z loginiga bog'langan, rahbarsiz. Shaxzod agentining 1 operatori (shaxzod_shaxzod) so'ralmagan — qo'shilmadi. Jami xodimlar: 67.
Oqibat: bu operatorlar ham davomat jadvalida chiqadi ("Keldim" bosmasa "Kelmadi").

**01.12 kech — "Boshqa tovar"da nom QO'LDA yoziladi (egasi; JONLIDA — server+klient deploy 01.12 kech, commit 6923ca6; bazaga yozilmaydi; jonlida login qilib ko'rilmagan):** tovar turi endi majburiy emas (ixtiyoriy tezkor tugma), ro'yxatda yo'q tovar ham HAMMA rollarga yoziladi;
"Erkin nom (admin)" tugmasi olib tashlandi. Server `productCatalog.ts` `productItemProblem`: to'ldirgich nom ("-", ".", 3 belgidan kam/harfsiz) rad; telefonga o'xshasa (`looksLikePhone` — iphone, samsung, redmi, "pro max" …) rang va xotira majburiy.
Klient `PhoneSelector.tsx` (xuddi shu so'zlar ro'yxati). Bu 29.11 dagi "erkin nom faqat admin" qoidasini ALMASHTIRADI. Testlar: product.catalog + deals.integration o'tdi.

**01.12 tun — maishiy texnika omborga IMEI'SIZ qabul qilinadi (egasi; JONLIDA — deploy 01.12 tun, commit 6792439):** `productCatalog.ts` `needsImei` — IMEI faqat telefonda majburiy
(katalog modeli, "Telefon" turi, nomi telefonga o'xshash yoki nomi BO'SH tovar); `dealChecks.service.ts` `warehouseImeiProblem` shuni ishlatadi (inventory `/status`, deals POST/PUT). Yozilgan IMEI baribir tekshiriladi.
`looksLikePhone`: nomda telefon bo'lmagan tur so'zi bo'lsa ("Samsung muzlatgich") telefon emas. Skaner bilan qabul (`/receive`) hamon IMEI so'raydi. Bu 23.11 dagi "IMEI'siz tovar — admin sabab bilan" qoidasini ALMASHTIRADI. Testlar 457/457.

**01.12 tun — KASSA YANGI OYDAN (egasi: "pul harakati yangi oydan, eski oy bilan aralashmasin"; JONLIDA — server+klient deploy 01.12 tun, commit 530002e; bazaga sxema o'zgarishi YO'Q; boshlang'ich qoldiq jonlida hali 0 — egasi kiritadi):**
hisob qoldiqlari = boshlang'ich qoldiq + `CASH_START_YMD` ('2026-12-01', `calculation.service.ts`) dan keyingi DDS yozuvlari; eski oy yozuvlari o'chirilmaydi, faqat joriy kassaga qo'shilmaydi.
`ledger.service.ts`: `getAccountBalances` (yangi hisob — DDS, Trust, sotuv, P&L/Balans, AI hammasi shundan oladi), `getStoredAccountBalances` (AccountBalance jadvali — boshidan beri, faqat moslik tekshiruvi uchun),
`cashStartDate` (avtotestda o'chiq, `CASH_START=on` bilan yoqiladi), `getCashOpening`/`saveCashOpening` (AppSetting `cash_opening.<hisob>`, standart 0; jurnal `CashOpening`). API `PUT /api/dds/opening` (ADMIN/CFO, sabab ≥5 belgi);
`/api/dds/summary` → `cashStart`, `opening`. Davr xulosasi (`period.service.ts`): dekabrdan boshlab oy oxiri qoldig'i shu usulda, noyabr — eski usulda. Klient: DDS sahifasida izoh + "Oy boshidagi qoldiqni kiritish" (`components/dds/CashOpeningModal.tsx`).
Boshlang'ich qoldiqni EGASI kiritadi (01.12 dagi haqiqiy naqd/karta/hisob-raqam) — taxmin bilan yozilmagan. Testlar 460/460 (`tests/cash.start.integration.test.ts`). `Balance`/`Daily` sahifalaridagi qotirilgan `'2026-11'` ga tegilmagan.

**01.12 tun — "Uzum Bank" ham ilova (egasi; ALOHIDA 6-ilova, Uzum bilan summasi qo'shilmaydi; JONLIDA — deploy 01.12 tun, commit c3a5223). Spravochnikda Uzum, Uzum Bank, Hamroh, Open provayderlari va foizi hali yo'q — egasi qo'shadi.**
**01.12 tun — ILOVALAR: Payme, Uzum, Birzum, Hamroh, Open (egasi; JONLIDA — server+klient deploy 01.12 tun, commit 558ecb0; sxema o'zgarishi YO'Q; jonlida login qilib ko'rilmagan):**
bu provayderlar orqali chekda TOVAR YO'Q — forma mahsulot bo'limini ko'rsatmaydi, server yuborilgan tovarni ham yozmaydi (`deals.routes.ts` POST `appDeal`), holat `MONEY_RECEIVED` (tovar kutish/ombor/eslatmalarga tushmasin; jadvalda "Tovarsiz (ilova)" — `serializeDeal.noGoods`), ombor ro'yxatidan chiqarilgan.
Qoida `calculation.service.ts`: `APP_PROVIDERS`, `appProviderOf` (faqat ANIQ nom), `isNoGoodsAppDeal`, `summarizeAppDebts`. Hisobot: Moliya → "Ilovalar qarzdorligi" (`/app-debts`, `pages/AppDebtsPage.tsx`, `GET /api/app-debts?startDate&endDate`, rollar ADMIN/CFO/MANAGER/COO/VIEWER) —
har ilova ALOHIDA karta (yechilgan limit, tasdiqlangan cheklar; tasdiq kutayotgani alohida), umumiy yig'indi ATAYLAB yo'q. Eski tovarli Payme/Birzum cheklari ham hisobotga kiradi (davr filtri bilan).
QARZNI KAMAYTIRISH (egasi "qo'shish kerak" dedi, 01.12 tun; jonlida): sahifada "<Ilova> to'lovini qabul qilish" (ADMIN/CFO/MANAGER/CASHIER) → `POST /api/app-debts/:app/payment` → `ledger.createDds` KIRIM, kategoriya "Ilovadan tushum" (`APP_PAYMENT_CATEGORY`), `sourcePerson` = ilova nomi (alohida jadval YO'Q — to'lov DDS yozuvining o'zi; DDS'dan o'chirilsa qarz qaytadi; P&L daromadiga kirmaydi — INCOME_TRANSFER).
Qarz qoldig'i = `APP_DEBT_START_YMD` (2026-12-01) dan beri tasdiqlangan cheklar limiti − to'lovlar (`appDebtBalance`), davr filtriga bog'liq emas; ortiqcha to'lov cheklanmagan (qoldiq manfiy bo'ladi). TAXMIN (egasi tasdiqlamagan): ilova TO'LIQ yechilgan limitni beradi; qarz 01.12 dan boshlanadi.
OCHIQ: Uzum, Hamroh, Open provayderlari va ularning foizi Spravochnikda yo'q (egasi qo'shadi — foizsiz provayderda chek saqlanmaydi); PUT'da provayder ilovaga almashtirilsa eski tovar o'chmaydi. Testlar 464/464.

**07.12 — KASSIR CHEKNI O'ZI TASDIQLAYDI (egasi: "kassir pul berayotganda tasdiqlashi kerak"; JONLIDA — server+klient deploy 07.12, commit ce969bd; bazaga yozilmaydi; jonlida login qilib ko'rilmagan; GitHub'ga push qilinmagan):**
`calculation.service.ts` `canApproveDeal` — ADMIN: kutayotgan va rad etilgan chek; KASSIR: FAQAT tasdiq kutayotgan chek. `deals.routes.ts` `/approve` → ADMIN+CASHIER; hujjatsiz chek / faktik summa farqi (bardoshdan katta) — kassir sabab bilan O'TKAZA OLMAYDI (`overridable: false`), faqat admin.
Rad etish, tasdiqlangan chekni tahrirlash/o'chirish — hamon faqat admin. Klient: kassir menyusida "Bitimlar" (`Sidebar.tsx` ROLE_PERMISSIONS, nishon bilan; `BottomNav`), sahifa "Tasdiq kutilmoqda" yorlig'ida ochiladi (`DealsPage`), `dealUtils.dealPermissions.approve`.
Kassir Bitimlar sahifasida HAMMA cheklarni va foyda/agent summalarini ko'radi (yashirilmagan — egasi so'ramagan); o'zi kiritgan chekni ham o'zi tasdiqlay oladi. Bu 20.11 dagi "faqat admin tasdiqlaydi" qoidasini kengaytiradi. Testlar 466/466; lokalda kassir akkaunti bilan ko'rilgan (tugma va oyna; tasdiq bosilmagan).

**08.12 — UZUM BANK MINIMAL DISKONTSIZ; CHEK FORMASIDA "QARZI BOR" YO'Q (egasi; JONLIDA — server+klient deploy 08.12, commit f0ecb89; bazaga yozilmaydi; jonlida login qilib ko'rilmagan; GitHub'ga push qilinmagan):**
`calculation.service.ts` `discountLimitsFor`: provayder Uzum Bank — `minPct: 0` (egasi: "20% dan kam ham ursa bo'ladi"; maks 45% qoladi; diskont ulushdan kam bo'lsa agentga 0). FAQAT Uzum Bank — boshqa ilovalar/provayderlarda minimal = ulush (egasi boshqasini aytmagan).
`DealFormModal.tsx`: ism maydonidan chiqilganda mijoz qarzini tekshirish (`/api/debtors/check-customer`), sariq ogohlantirish va admin kodi so'rash OLIB TASHLANDI (tekshiruv faqat klientda edi; server yo'li qolgan, ishlatilmaydi). Sotuv oynalaridagi (nasiya) qarz tekshiruvi tegilmagan. Testlar 467/467; brauzerda ko'rilmagan.
`scripts/report-dec-expense.ts [YYYY-MM]` — oy chiqimlari tahlili (faqat o'qiydi). 07.12: egasi "real 739 839 900, platformada 710 mln" dedi — 710 791 720 = 01–06.12 DDS chiqimi; 01–07.12 = 789 277 700; uning raqami manbasi so'ralgan, javob yo'q.

**08.12 kech — CHEK CHIQIMI DDS'GA CHEK SANASI BILAN (egasi: "07.12 da urilgan, 08.12 da tasdiqlangan — moliyada 08.12 da turibdi"; JONLIDA — server deploy 08.12 kech, commit d5f0660; eski yozuvlar JONLI BAZAGA YOZILDI 09.12: zaxira `backups/db-raw-db-2026-12-09T07-35-11-478Z.json` (115 MB), `fix-check-expense-dates.ts --apply` 30 ta yozuv, qayta dry-run 0):**
`calculation.service.ts` `checkExpenseDate(dealDate, now)` — chek shu oyniki bo'lsa chek sanasi, o'tgan oy cheki yangi oyda tasdiqlansa tasdiqlangan kun (tekshiruvdagi oyga tushmasin); `ledger.approveDeal` chek chiqimi va "Yaxlitlash farqi"ni shu sana bilan yozadi. Testlar 470/470.
Eski yozuvlar: `scripts/fix-check-expense-dates.ts [--from=] [--apply]` (faqat `dateTime` ni chek sanasiga o'zgartiradi; summa/hisob/kassa qoldig'i o'zgarmaydi). Jonli dry-run 08.12: 169 chek yozuvidan 30 tasi boshqa kunda, jami 125 382 980 (shundan 21 tasi 04.12 → 03.12, 99 332 180). TAXMIN: egasi chiqim chek sanasida turishini xohlaydi (aniq "shunday qil" demagan — javobida tasdiqlansin).

**09.12 — UZUM BANK ULUSHI 10%, QOLGANI AGENTGA (egasi: "foizi 10% bo'lsin, qolgani agent foydasiga, kechagi cheklarni ham"; JONLI BAZAGA YOZILDI 09.12 (egasi "Ha, yoz"): zaxira `backups/db-raw-db-2026-12-09T07-35-11-478Z.json` (shu kungi, yangi zaxira olinmadi), 2 qoida → 10%, recalc 10 chek, qayta dry-run 0; kod deploy kerak emas):**
Sabab: Spravochnikda "Uzum bank" (do'kon Uzum) qoidasi 2 ta — ulush 25%/foyda 15% va ulush 20%/foyda 10%; 01–07.12 cheklari 10% ulush bilan hisoblangan, 08.12 dan agent 0 bo'lib qolgan.
Reja: `scripts/apply-uzum-bank-rate-0912.ts --apply` (ikkala qoida → ulush 10%, profitPercent bo'sh) → `recalc-deals.ts --provider="Uzum Bank" --from=2026-12-01` dry-run/--apply (yangi filtrlar `--provider`, `--from`).
Dry-run 09.12: 10 ta dekabr cheki o'zgaradi (#8494, #8496, #8504, #8508, #8509, #8511, #8512, #8513, #8514, #8516): agent 9 200 → 868 920. #8492 (sanasi 28.11, agent 460 000, foyda 0) — noyabr, tegilmaydi (egasidan so'ralgan).

**09.12 — Noyabr cheklari kunma-kun hisoboti (egasi so'rovi):** Google Sheets `1iTDDEFisRlvS_7bz54sENdB8GlAdHa1szGZjO6zmB8U` — "Jami" + har kun alohida varaq (30 ta); `scripts/report-month-days-xlsx.ts <fayl.xlsx> [YYYY-MM]` (faqat o'qiydi; rad etilgan chek jamiga kirmaydi). Noyabr: 440 chek, yechilgan limit 3 882 095 800.

**09.12 kech — JAHONGIR JAMOASI OPERATOR ULUSHI DEKABRDAN POG'ONALI (egasi; JONLIDA — server+klient deploy 09.12 kech, commit 7fd4bd0; bazaga yozilmaydi; jonlida login qilib ko'rilmagan; push qilinmagan):**
`calculation.service.ts` `OPERATOR_SHARE_RULES` Jahongir `tiered` (`fromMonth` 2026-12, fiksa 3 000 000/oy, oylik yechilgan limit 500 mln gacha 0.5%, oshsa 0.7%, 600 mln dan oshsa 1%), `operatorTierPct`, `isTieredMonth`, `calcOperatorShares`. Noyabr va boshqa jamoalar eski qoidada.
Egasi "Ha, chiqar" dedi: foiz oyning BUTUN limitiga (faqat oshgan qismiga emas). OCHIQ: fiksa ulush summasiga QO'SHILMAGAN — faqat izohda va `report-operator-shares.ts 2026-12-01` da ko'rinadi (kimga beriladi — hamma operatorgami, aniq emas). Izoh kaliti `team.share_hint_tiers`. Testlar 471/471. 01–09.12: 16 operator, eng kattasi 154 989 000 — hammasi 0.5% pog'onasida.

**09.12 tun — JAHONGIR: AGENT FOYDASI = OPERATOR ULUSHI, QOLGANI KOMPANIYAGA (egasi: "сам доля Жахонгира отдельно не считается… остальное идёт в прибыль компании; в Комиссия агента — по новому правилу"; JONLIDA — server deploy 09.12 tun, commit a9f6bd3; JONLI BAZAGA YOZILDI 09.12 tun (egasi "Ha, chiqar"): 148 chekning yozishdan oldingi holati `backups/jahongir-deals-before-recalc-2026-12-09T16-31-22-986Z.json` (to'liq zaxira sekin yuklangani uchun kutilmadi; kunduzgi to'liq zaxira `db-raw-db-2026-12-09T07-35-11-478Z.json`), `recalc-deals.ts --agency=Jahongir --from=2026-12-01 --apply --skip-store-ledger` 148 chek, qayta dry-run 0, do'kon daftari dry-run 0; push qilinmagan):**
`calculateDeal`: agentlik Jahongir va chek oyi >= 2026-12 → `agentAmount` = yechilgan limit × pog'ona foizi (`DealCalculationInput.operatorSharePct`, berilmasa 0.5%), foyda = eski foyda + (eski agent ulushi − yangi). Foizni `team.service.ts` `operatorSharePctForDeal` beradi (operatorning shu oydagi TASDIQLANGAN limiti) — deals POST/PUT va `recalc-deals.ts` (yangi filtr `--agency=`) uzatadi; bot/dealSplit/sale/ledger chaqiruvlari uzatmaydi (0.5% oladi).
DIQQAT: operator 500/600 mln dan oshsa o'sha oyning eski cheklari o'zi yangilanmaydi — `recalc-deals.ts --agency=Jahongir --from=<oy boshi>` dry-run/--apply kerak. Fiksa 3 000 000 chekka yozilmaydi (ochiq savol).
Jonli dry-run 09.12: 148 chek (01–09.12), agent 60 823 650 → 4 879 855, kompaniya foydasi 199 447 220 → 255 035 515. Reja: zaxira → deploy → recalc --apply → dry-run 0 → store ledger dry-run. Testlar 474/474.

**11.12 — KIRIM TZ ("ТЗ: приходы DDS — типы и критерии", Claude Docs `claude.ai/artifact/DLmFbyaAmrpGdj84z6RWbj`, docs connector bilan o'qiladi), 1-BOSQICH JONLIDA (egasi "Ha, chiqar", 11.12 kech: zaxira `backups/db-raw-db-2026-12-11T16-26-44-205Z.json` (168 MB), jonli bazaga `prisma db push --accept-data-loss` — faqat qo'shimcha, server+klient deploy, commit 93a7d51; jonlida login qilib ko'rilmagan; push qilinmagan). Egasi 11.12: "hammasini qo'shish kerak" — TZ ning qolgan bosqichlari ham qilinadi:**
Sxema (faqat qo'shimcha): `DdsTransaction` + `incomeType, incomeSubtype, counterpartyId, currency ("UZS"), amountCurrency, rate, stornoOfId (unique), stornoReason, stornedAt`; yangi `Counterparty {name unique, group}`, `ExchangeRate {ymd, rate}`.
Qoidalar `calculation.service.ts` (fayl oxiri): `INCOME_TYPES` (9 tur: SALE, PROVIDER_RETURN, CASH_FOR_GOODS, DAFTAR, DEBT_REPAYMENT, LOAN, INVESTMENT, TRANSFER, OTHER; `pnl` — faqat 1–4), `incomeProblem` (tur/kichik tur/kontragent majburiy; xaridor ↔ qarz/investitsiya bloki; $ kurssiz blok; "Boshqa"da izoh), `incomeAmountUzs`, `incomeCategoryFor` (Trust → "Trust 1 daromadi", do'kon tanlansa → "Do'kondan tushum" — eski daftarlar ishlashi uchun), `COUNTERPARTY_SEED` (jadval bo'sh bo'lsa bir marta yoziladi).
Server `dds.routes.ts`: POST `/` — kirimda tur majburiy (400 `INCOME_RULE`), `amount` USD bo'lsa dollarda keladi va so'mga aylantiriladi, shu kontragent+summa ±1 kun → 409 `POSSIBLE_DUPLICATE` (`confirmDuplicate: true` bilan o'tadi — TZ dagi "qoralama" holati o'rniga); `GET /income-meta?date`, `POST /counterparties` va `PUT /rate` (ADMIN/CFO), `POST /:id/storno {reason}` (ADMIN/CFO; `ledger.stornoDds` — teskari yozuv, kategoriya "Storno", INCOME_TRANSFER; Trust/do'kon daftaridagi to'lov bekor bo'ladi; sotuv to'lovi va chek yozuvi storno qilinmaydi); DELETE `/:id` kirim uchun 400 `STORNO_ONLY`. Avtotestda qoidalar faqat `INCOME_RULES=on` bilan.
Klient: `DdsFormModal.tsx` (kirimda tur, kichik tur, kontragent, valyuta/kurs, "So'mda: …", takror tasdig'i; eski kategoriya va "mas'ul shaxs" maydonlari kirimda yashirin; xaridor qarzi tugmalari avvalgidek), `DdsPage.tsx` (kirimda o'chirish o'rniga "Storno qilish" + sabab; "$ × kurs" va storno belgilari). Testlar 484/484 (`tests/income.rules.integration.test.ts`); lokal brauzerda admin bilan ko'rilgan: 1 750 $ × 11 950 = 20 912 500, takror 409, storno.
DIQQAT (jonliga chiqsa): kassir tursiz/kontragentsiz kirim yoza olmaydi; kirimni hech kim o'chira olmaydi (menejer ham storno qila olmaydi); Sheets DDS sinxronlashi, bot, ilova to'lovi, sotuv to'lovi `ledger.createDds` orqali tursiz yozishda davom etadi (tur berilmaydi).
QILINMAGAN (keyingi bosqichlar): bog'lash (sotuv/cheklar/qarz kartochkasi) va avtomatik amallar; holatlar Qoralama→O'tkazilgan→Tasdiqlangan; ichki o'tkazma juft yozuvi; asos fayli; hisob spravochnigi (karta egasi, $ kassa); qarz/investor kartochkalari; 3, 6–9, 12-tekshiruvlar; kunlik kassa yopish; 5 hisobot; noyabr ma'lumotlarini ko'chirish; P&L'ni tur bo'yicha hisoblash.

**11.12 tun — KIRIM TZ 2-BOSQICH: ICHKI O'TKAZMA (JONLIDA — 11.12 tun, 3–7-bosqich bilan birga chiqdi):**
`ledger.service.ts` `createTransfer` (bir hisobdan chiqim + ikkinchisiga kirim, ikkalasi INCOME_TRANSFER, kategoriya "Ichki o'tkazma", bir xil `transferPairId`), `deleteTransferPair`; `POST /api/dds/transfer` (WRITE_ROLES); DELETE `/:id` juftning ikkalasini o'chiradi (`deletedIds`); storno qilinmaydi; `/summary` da o'tkazma `totalIncome/totalExpense` ga kirmaydi (`totalInternalTransfer` alohida; hisoblar kesimida ko'rinadi). POST `/` da tur TRANSFER — 400. Forma: tur "Ichki o'tkazma" → "Qaysi hisobdan / Qaysi hisobga". "$ → so'm" konvertatsiyasi QILINMAGAN ($ hisobi yo'q — 3 ta hisob). P&L/Balans/boshqa hisobotlar o'tkazmani hali alohida ajratmaydi (INCOME_TRANSFER bo'lgani uchun OPEX/COGS ga kirmaydi). Testlar 485/485; brauzerda ko'rilmagan.
KEYINGI (3-bosqich, egasidan savol): provayder qaytargan pulni cheklarga bog'lash — mavjud do'kon daftari / Trust daftari bilan qanday bog'lanadi va Rebus 87% / Iman 85% foizlari qayerdan olinadi.

**11.12 tun — KIRIM TZ 2–7-BOSQICH JONLIDA (egasi "Ha, chiqar", 11.12 tun: zaxira `backups/db-raw-db-2026-12-11T17-02-13-697Z.json` (168 MB), jonli bazaga `prisma db push` — ogohlantirishsiz, faqat qo'shimcha; server+klient deploy, commit 0e9ff80; yangi yo'llar 401 qaytaradi, klient to'plamida yangi kalitlar bor; jonlida login qilib ko'rilmagan; push qilinmagan; ichki o'tkazma va Spravochnikdagi "yashirilganlar ko'rinmaydi" ham shu deploy bilan chiqdi). Egasi qilishi kerak: DDS → "Qarz kartochkalari" → provayderlar foizi va mos nomlar; qarz kartochkalari. Noyabr --apply QILINMAGAN. Jonliga qo'shilgan jadval/ustunlar: `DdsLink`, `DebtCard`, `DdsAttachment`, `CashDayClose`, `DdsTransaction.transferPairId/needsReview/reviewReason/confirmedAt/confirmedById`, `Counterparty.returnPct/matchNames/buyerId` — deploydan oldin zaxira + `prisma db push`, hammasi qo'shimcha):**
- **Bog'lash (`services/incomeLink.service.ts`):** PROVIDER_RETURN / CASH_FOR_GOODS — `dealIds` (kontragentning to'lanmagan cheki bo'lsa MAJBURIY; "tovar o'rniga pul" — bitta chek); kutilgan = yechilgan limit × `Counterparty.returnPct` (foiz bo'sh bo'lsa — chekdagi `calculatedAmount`); kontragent cheklari = do'kon YOKI provayder nomi kontragent nomiga / `matchNames` ga teng TASDIQLANGAN cheklar, faqat `INCOME_LINK_START_YMD` (2026-12-01) dan; farq > 1% → 409 `AMOUNT_DIFF` (`confirmDiff` bilan o'tadi, tasdiq kutadi); to'langan chek → 409 `DEAL_PAID`, sotilgan chek → `DEAL_SOLD`. Chekka tushgan pul = `DdsLink` yig'indisi (storno sanalmaydi). Do'konlar/Trust daftari O'ZGARMAGAN (TAXMIN — egasi savolga javob bermay "hammasini qil" dedi: TZ dagi "limit × %" faqat shu yangi bog'lash hisobida).
  SALE — kontragent Sotuvlardagi xaridorga mos kelsa (`buyerId` yoki bir xil nom) qarz eng eski sotuvdan yopiladi (`payBuyerDebt`, DDS yozuvlari tur+kontragent bilan), ortig'i / sotuvsiz to'lov — avans (tasdiq kutadi). DEBT_REPAYMENT — `debtCardId` majburiy, qoldiqdan oshmaydi; LOAN → `WE_OWE` kartochka (`dueDate`), INVESTMENT → `CAPITAL` kartochka. Storno kartochkalarni orqaga qaytaradi (`revertLinksInTx`).
- **Tasdiq (TZ "qoralama" o'rniga):** kirim darhol kassaga tushadi, lekin `needsReview` + `reviewReason` (takror tasdiqlangan, farq, avans, "boshqa kirim", bog'lanmagan provayder to'lovi); `POST /api/dds/:id/confirm` (ADMIN/CFO); ro'yxat `?review=1`.
- **Asos fayli:** naqd bo'lmagan har qanday kirim yoki ≥ 10 mln — `proof {fileName, mimeType, dataBase64}` majburiy (400 `PROOF_REQUIRED`; rasm/PDF, 3 MB; avtotestda faqat `INCOME_PROOF=on`); `/api/dds/:id/attachments`, `/attachments/:attId`.
- **Yo'llar (`dds.routes.ts`):** `GET /link-options`, `PUT /counterparties/:id` (foiz 87 yoki 0.87, mos nomlar), `GET/POST /debt-cards`. Klient: `DdsFormModal` (cheklar ro'yxati, kutilgan/farq, qarz kartochkasi, muddat, asos fayli), `DdsPage` ("Kunni yopish", "Qarz kartochkalari", "Tasdiq kutayotganlar", bog'langan cheklar, asos fayli), `IncomeDirectoryModal.tsx`.
- **Kunlik kassa yopish (yordamchi agent):** `cashClose.service.ts`, `/api/cash-close` (GET `/`, `/list`, POST `/` — farq bo'lsa 409 `CASH_DIFF` + adminlarga xabar, DELETE `/:ymd` — faqat ADMIN, sabab bilan), `DayCloseModal.tsx`; yopilgan kunga faqat ADMIN/CFO yozadi (`assertDayOpen` — POST, transfer, storno, delete; avtotestda `DAY_CLOSE_CHECK=on`). Faqat so'm (3 hisob) — $ kassasi yo'q; tizim qoldig'i manfiy kunni yopib bo'lmaydi.
- **Hisobotlar (yordamchi agent):** Moliya → "Kirim hisobotlari" (`/income-reports`, `IncomeReportsPage.tsx`, `/api/income-reports/by-type | by-counterparty | cheque-profit | unlinked | providers`, hammasi `?format=xlsx`; ADMIN/CFO/MANAGER/COO/VIEWER). "Cheklar foydasi" saqlangan `Deal.profit` ni ko'rsatadi; ikki kontragentga mos chek provayderlar yig'indisida ikki marta sanalishi mumkin.
- **Noyabr ko'chirish:** `scripts/migrate-november-incomes.ts [--month=] [--apply]` (faqat tur/kichik tur/kontragent/needsReview yozadi). Jonli DRY-RUN 11.12 (`backups/migrate-november-incomes-dryrun.txt`): noyabrda saytda 61 kirim, 1 581 010 530; avtomatik 36 ta (922 156 750), qo'lda 25 ta (658 853 780 — "Посещение долга", "Комиссии агентов", "Продажи техники", "Tushum" …). --apply QILINMAGAN. TZ dagi KJ-…/UMR-… yozuvlar va Umirzoq 1 675 762 840 saytda YO'Q (egasining jurnalida) — jurnal manbasi kerak.
- Testlar 508/508; lokal brauzerda admin bilan ko'rilgan: provayder foizi saqlash, cheklarni belgilash (kutilgan 17 400 000, farq), tasdiq, kun yopish oynasi, hisobotlar sahifasi. SINALMAGAN: haqiqiy fayl yuklash (UI), kunni haqiqatda yopish, Excel fayllar ichini ko'z bilan, kassir roli ko'rinishi.
- QILINMAGAN (TZ dan): $ kassa / nomli kartalar (hisoblar spravochnigi — hozir 3 hisob); kirimni tahrirlash qoidalari (tahrir yo'q — storno + qayta kiritish); "foyda olindi" belgisini chekka yozish (hisobotda hisoblanadi); P&L'ni kirim turi bo'yicha qayta qurish; sof qoidalar `incomeLink.service.ts` da (calculation.service'ga ko'chirilmagan); bot/Sheets/ilova to'lovi tursiz yozadi.

**11.12 tun — TX-1842 o'chirildi (egasi "o'zing o'chirib tashla", "o'chirish"; JONLI BAZAGA YOZILDI):** kirim 92 101 600, naqd, "01/12 dagi boshlang'ich summa" (admin 11.12 da qo'lda kiritgan; eski klient oynasida o'chira olmagan — kirim endi faqat storno). `scripts/delete-tx-1842-1112.ts` (BIR MARTALIK), nusxa `backups/tx-1842-before-delete-2026-12-11T16-57-46-186Z.json`, to'liq zaxira shu kungi `db-raw-db-2026-12-11T16-26-44-205Z.json`. Boshlang'ich qoldiq DDS → "Oy boshidagi qoldiqni kiritish" orqali kiritilishi kerak (TZ da 71 101 600 so'm + 1 750$). Egasi keyin aniqladi: "o'chirilgan do'konlar srazu O'CHIB ketishi kerak" — Spravochnikda yashirilgan (isActive=false) do'kon va provayderlar endi ro'yxatda ko'rinmaydi, "Yashirilganlarni ko'rsatish (N)" havolasi bilan ochiladi va qayta yoqiladi (`ReferencesPage.tsx` `showHidden`; JONLIDA 11.12 tun; lokal brauzerda ko'rilgan). Agentliklar ro'yxati o'zgarmagan.

## 01.12 — YANGI DIZAYN + MENYU + DAVRLAR (lokal ish tarixi; yuqoridagi band bo'yicha JONLIDA)
Egasi video (skevomorf dashboard) va TZ hujjati berdi: Claude Docs "Dasturchi uchun TZ — 1-bosqich" (`claude.ai/artifact/TDRvhSt3y5dWNBAZN1PyCJ`, docs connector bilan o'qiladi) —
4 blok, tartibi: (2) yangi oydan ishlash/davrlar → (1) tuzilma/xodimlar → (4) davomat (Keldim/Ketdim, selfi, ofis IP) → (3) vazifalar (so'rov, kuzatuvchi, shablonlar, avto-vazifalar).
- **Dizayn (lokalda tayyor):** videodagi skevomorf tuzilish, lekin rang KO'K (egasi 01.12: "jigarrangni ko'k qil" — jigarrang/krem palitra bekor): och ko'k-oq fon, to'q ko'k "tabletka" panellar, bo'rtma kartalar — tokenlar `client/src/index.css` (`--bg-sheet`, `--hl`; `.fm-pill`, `.fm-knob`, `.fm-board`, `.fm-screw`), `tailwind.config.js` (`shadow-raised/well`, `bg-sheet`), Button dumaloq.
  Keng ekran qobig'i: `Header.tsx` (to'q tasma, o'rtada AI qatori), `NavRail.tsx` (`NavRail` — chap rels = BO'LIMLAR, `SectionTabs` — pastki tasma = bo'lim sahifalari). Mobil: eski yon menyu (`Sidebar`, endi `lg:hidden`) + `BottomNav` (to'q tabletka).
- **Admin menyu tuzilishi:** 6 bo'lim — Asosiy (Dashboard, Vazifalar), Savdo, Moliya (DDS, Kunlik, Balans, P&L, Fin model, Telegram cheklar, Davrlar), Hamkorlar (Trust, Do'konlar, Qodir, Daftar, Nazorat), Jamoa, Sozlamalar.
  `Sidebar.tsx`: `MENU`, `GROUP_ORDER`, `GROUP_ICON`, `useNavMenu`, `useNavBadges`, `badgeFor` (uchala navigatsiya shundan oladi).
- **Davrlar (TZ 2-bo'lim; lokal bazaga db push qilingan):** sxema `Period {ym, status OPEN|REVIEW|CLOSED, snapshot}`, `DdsTransaction.isLate/lateReason`, `Deal.isLate/lateReason`.
  Qoida — `calculation.service.ts` `periodWriteProblem` (REVIEW: faqat ADMIN/CFO + sabab ≥5 belgi; CLOSED: hech kim), `isLateEntry`, `defaultPeriodStatus`; baza — `services/period.service.ts`
  (`ensurePeriods` — joriy oy OPEN, o'tgan oy REVIEW, birinchi murojaatda; `assertPeriodWritable`; `periodSummary`; `closePeriod`). `LedgerError` endi `services/ledgerError.ts` da (`code` bilan).
  Tekshiruv joylari: `ledger.createDdsInTx/deleteDdsInTx` (`actor: {role, reason}`), deals POST/PUT (faqat sana/summa/do'kon/provayder/agent o'zgarsa)/DELETE, trust payment. API `/api/periods` (`/`, `/:ym/summary`, `/:ym/late`, `POST /:ym/close` — ADMIN).
  Klient: `services/periods.ts` (`usePeriods`, `installPeriodReasonRetry` — server `PERIOD_REASON` qaytarsa sabab so'rab qayta yuboradi), `DateRangeFilter` da oy almashtirgich (hamma sahifada), `/periods` sahifasi; Dashboard/Bitimlar/DDS/P&L odatiy davri — joriy oy.
  Avtotestda tekshiruv faqat `PERIOD_CHECK=on` bilan (testlar 2001-yil sanalari bilan yozadi). Testlar 416/416.
- **TZ 2-bo'lim qoldig'i (01.12 kech, lokalda):** "Tuzatish" — `DdsTransaction.correctsId`, DDS formasida "asl operatsiya raqami" maydoni (`correctsTxNumber`); sotuv/qarz to'lovi `actor` uzatadi (`sales.routes.ts` `periodActor`); dashbordda "… hali yopilmagan" eslatmasi.
  Qolgan: `debtors.routes.ts` va `inventory` sotuv yo'llari har doim hozirgi sana bilan yozadi (o'tgan oyga tushmaydi); tekshiruvdagi oy sotuvini QAYTARISH (eski DDS o'chadi) rolsiz rad etiladi.
- **TZ 1, 3, 4-bo'limlar (01.12 kech; FAQAT LOKALDA, lokal bazaga `db push --accept-data-loss` — faqat yangi bo'sh ustunlarga unique ogohlantirishi):**
  Rollar: YANGI ROL QO'SHILMADI — huquq xodimlar daraxtidan (`Employee.managerId`): ADMIN (=CEO) va COO (=ops) hammani ko'radi; qolganlar o'zi + bo'ysunuvchilari. `services/staff.service.ts`
  (`loadOrg`, `subtreeOf`, `visibleEmployeeIds/UserIds`, `canAssignTask`, `managerUserId`, `opsUserIds`). Login ↔ xodim: `Employee.userId` (admin "Xodimlar"da biriktiradi) — biriktirilmagan login davomat belgisi qo'ya olmaydi.
  - **Tuzilma:** `Employee` + `userId, telegram, managerId, weeklyDayOff (1–7), status, level`; `/api/staff` (`routes/staff.routes.ts`; tahrir ADMIN/HR_MANAGER, oklad/daraja faqat ADMIN, `POST /seed` — TZ jadvalidagi 7 xodim), sahifa `/staff` (`StaffPage.tsx`, daraxt/ro'yxat).
  - **Sozlamalar ma'lumotnomasi:** `calculation.service.ts` `WORK_RULE_DEFAULTS` + `cleanWorkRule`; baza AppSetting `rule.<nom>` (`services/settings.service.ts` `getWorkRules/saveWorkRules`, jurnal bilan); `/api/staff/rules`, sahifa `/settings` (`RulesPage.tsx`). Raqamlar kodga yozilmaydi.
  - **Davomat:** `WorkDay` (`employeeId+ymd` unique), `WorkSelfie` (Bytes, 60 kun), `LeaveRequest`; qoidalar `calculation.service.ts` (`checkInStatus`, `checkOutStatus`, `unmarkedDayState`, `attendancePlace`, `shareOfStatus`);
    `/api/attendance` (`today`, `check-in`, `check-out`, `month`, `export` (exceljs), `selfie/:id`, `leave`, `leave/:id/decide`, `day` — tuzatish, ADMIN/COO sabab bilan). IP — `lib/clientIp.ts` (x-real-ip → x-forwarded-for → req.ip).
    Klient: `/attendance` (hamma rollar), `components/attendance/AttendanceCard.tsx` (getUserMedia selfi + ixtiyoriy geolokatsiya; dashbordda ham). "Kelmadi" bazaga yozilmaydi — jadvalda hisoblab ko'rsatiladi, ops Ruxsatli/Sababsiz tanlaganda yoziladi. 10:05 xabari va eski selfilarni o'chirish — `/today` chaqirilganda kuniga bir marta (cron yo'q).
  - **Vazifalar (yordamchi agent yozgan):** `kaizen.service.ts` (holatlar YANGI→QABUL→JARAYONDA→TEKSHIRUVDA→BAJARILDI, QAYTARILDI, BEKOR, RAD; `kind` TASK/REQUEST serverda `canAssignTask` dan), `kaizen.routes.ts`,
    `services/taskAutomation.service.ts` (`runTaskAutomation` — `GET /api/kaizen/tasks` da, 5 daqiqada bir: eslatmalar, muddati o'tgan, eskalatsiya ops'ga, shablonlardan vazifa, avto-vazifalar `goods:`/`stage:` 01.12.2026 dan; `createOnboardingTask`),
    `TaskEvent` (tarix), `TaskTemplate` (`/api/kaizen/templates`, `/seed` — 7 ta, hammasi DAILY 18:00, lavozim bo'yicha). Klient `KaizenPage` + `components/kaizen/{TaskModals,TaskViews,TeamStats,Templates,Ideas}.tsx`.
    Qilinmagan/soddalashtirilgan: "hamkor kelishilgan muddatda to'lamadi" avto-vazifasi (ERPda bunday muddat yo'q); shablon vazifasi kunning birinchi `GET /tasks` da yaratiladi; ADMIN birovning vazifasini bekor qila olmaydi (faqat bergan odam).
  Testlar 447/447, klient build o'tdi. Brauzerda ko'rilgan: Xodimlar daraxti, Davomat, Sozlamalar, Vazifalar (kanban). SINALMAGAN: haqiqiy kamera/geolokatsiya, Excel, ariza tasdiqlash UI, sudrab o'tkazish, admin'dan boshqa rol ko'rinishi, Telegram xabarlari.
- **TZ kamchiliklari yopildi (01.12 tun; egasi: "hammasi bitishi lozim"; lokalda, testlar 456/456):**
  hamkor to'lov muddati — Sozlamalar `partnerPayDays` (bo'sh = o'chiq; BITTA umumiy muddat, hamkor bo'yicha alohida emas) → `taskAutomation.createPartnerPayTasks` (do'konlar + Trust, eng eski to'lanmagan qarz `oldestUnpaidDebtDate`, moliyachiga/CFO);
  kalendar `min` — `minWritableYmd` (DDS va bitim formasi); Sheets DDS yuklash yopilgan oyga tegmaydi (`sheetsSync.service.ts`); sotuvni qaytarish `actor` bilan; yopish xulosasida agentlarga qarz = hisoblangan ulush − nomida "agent" bor DDS chiqimlari (`isAgentPayoutCategory`; to'lovlar "Agentlarga to'lov" kategoriyasi bilan yozilishi kerak);
  tuzilma seed + ROP vakansiyasi + call-markaz operatorlari (jahongir loginiga bog'langan operatorlar, loginlari bilan); xodim tahriri — sabab majburiy; "Keldim/Ketdim" har rolning bosh sahifasida (`App.tsx`, `ROLE_DEFAULT_HOME`); Agentlar sahifasi odatiy davri — joriy oy; "Agentlar ulushi" shabloni — oyning 10-sanasi.
  Yangi testlar: `tests/attendance.integration.test.ts` (belgi, IP/geo, ariza, Excel, tuzatish), `tests/partner.rules.test.ts`. Brauzerda: operator ko'rinishi (faqat o'zi), Davrlar.
  DIQQAT: LOKAL muhitda Telegram bot tokeni bor va 1 foydalanuvchida telegramId bor — lokal sinov (vazifa yaratish, ariza) haqiqiy Telegram xabari yuborishi mumkin; lokalda bildirishnomali amallarni qo'lda sinama yoki mock bilan testda sina.
  Hali sinalmagan: haqiqiy kamera oynasi, kanbanda sudrash (UI), avto-vazifalarning jonli ishlashi (kod va qoida testlari bor).
- **Jonliga chiqarish tartibi:** zaxira → `prisma db push --accept-data-loss` (hammasi qo'shimcha: yangi jadvallar va ustunlar; ogohlantirish faqat yangi bo'sh ustunlardagi unique) → server+klient deploy → admin: Sozlamalarda ofis IP, Xodimlarda tuzilma va loginlar, Vazifalar → Shablonlar → boshlang'ich to'plam. Jonlida birinchi murojaatda 2026-11 "Tekshiruvda", 2026-12 "Ochiq" bo'ladi — shundan keyin noyabrga faqat admin/moliyachi sabab bilan yozadi.

## 29.11 kech — TOVAR KIRITISH CHEKLOVI (3-vazifa; JONLIDA, bazaga yozilmaydi; commit 2919f17)
- Tovar nomi: katalog telefoni (`server/src/services/productCatalog.ts` PHONE_CATALOG = `client/src/constants/phoneModels.ts`, test tenglikni tekshiradi) — xotira va rang MAJBURIY;
  yoki "Boshqa tovar" = tur + model (`PRODUCT_CATEGORIES`: Telefon* , Noutbuk, Planshet, Smart soat, Quloqchin, O'yin pristavkasi, Televizor, Kir mashina, Muzlatgich, Konditsioner, Kofe mashinka, Atir; *Telefon turida ham xotira+rang).
  Erkin nom — faqat ADMIN, overrideReason bilan (400 `PRODUCT_RULE`). Sabab: 15–29.11 dagi 203 tovarning ~1/3 telefon emas edi, "-", "17 pro max", "Ishonch" kabi nomlar bor edi.
- IMEI chek kiritishda majburiy EMAS, lekin yozilsa darhol tekshiriladi (15 raqam, Luhn, noyob) — `dealChecks.service.ts` `entryImeiProblem` (400 `IMEI_RULE`). Omborga qabulda avvalgidek majburiy.
- PUT: faqat yangi/o'zgargan tovar qatorlari va yangi IMEI'lar tekshiriladi (eski cheklar tahriri to'xtamaydi). Klient: `PhoneSelector.tsx` ("Boshqa tovar", "Erkin nom (admin)", "Tanlanmagan: ..."). Testlar 405/405.
- Bot/Sheets orqali kiritish bu tekshiruvdan o'tmaydi. 2-vazifa nima ekani hali so'ralgan.

## 29.11 — VAZIFALAR (KAIZEN) JONLIDA (egasi: "1. Задачалар билан ишлаш учун толик тизим", "kaizen holati bo'lishi kerak")
Zaxira `backups/db-raw-db-2026-11-29T12-10-12-260Z.json` (37 MB, ~10 daqiqa), db push (Task kengaytirildi, yangi `TaskComment`, `KaizenIdea`; birinchi urinish P1017 — qayta urinildi), server+klient deploy (commit'lar f6508aa, c7f3bc3).
- Menyu "Vazifalar" (`/kaizen`, HAMMA rollarga — `Sidebar.tsx` oxirida qo'shiladi), `pages/KaizenPage.tsx` + `components/kaizen/TaskModals.tsx`; server `routes/kaizen.routes.ts`, qoidalar `services/kaizen.service.ts`.
- Vazifa: YANGI → JARAYONDA → TEKSHIRUVDA → BAJARILDI | BEKOR; beradi — ADMIN/MANAGER/COO/CFO/HR_MANAGER (boshqalar faqat o'ziga); ijrochi boshlaydi/topshiradi, bergan odam (yoki admin) qabul qiladi/qaytaradi (sabab majburiy).
  Takrorlanuvchi (DAILY/WEEKLY/MONTHLY) — qabul qilingach keyingisi yaratiladi; izoh + fayl (bazada, 3 MB); chekka bog'lash (dealNumber); xabarlar `notifyUser` (yangi, topshirildi, qabul/qaytarildi, izoh) va kuniga bir marta muddat (24 soat qoldi / o'tdi; AppSetting `task_due_check_ymd`).
- Kaizen taklifi: 5 nega, asl sabab, taklif; bosqich TAKLIF → QABUL (rahbar vazifa yaratadi) → BAJARILMOQDA (vazifa boshlanganda) → TEKSHIRUV (hamma vazifa bajarilganda) → JORIY (natija majburiy) | RAD. Hamma ko'radi.
- Natija: `/api/kaizen/stats?from&to` — xodim bo'yicha vazifalar, bajarilgan, muddati o'tgan, o'z vaqtida %, takliflar.
- Tekshirilmagan: haqiqiy Telegram xabari; oddiy xodim akkauntidan ko'rinish (faqat admin bilan lokalda sinalgan).
- **Keyingi: 3-vazifa "товар уришдаги хатоликлар учун чеклов"** — ⭐ taklif: tovar nomi faqat katalogdan ("Boshqa" faqat admin), rang+xotira majburiy, IMEI chek kiritishda tekshiriladi (15 raqam, Luhn, noyob). Egasi javob bermagan; 2-vazifa ro'yxatda yo'q — so'ralgan.

## 26.11 — AGENTLIKKA XOS FOIZ (SHAXZOD) VA SPRAVOCHNIKDA PROVAYDER → DO'KONLAR (egasi; JONLIDA)
Zaxira `backups/db-raw-db-2026-11-26T13-41-47-307Z.json`, db push (`CommissionRule.agencyId`), `scripts/apply-shaxzod-rules-2611.ts --apply --recalc`, server+klient deploy (commit 85c26ae).
- `resolveCommission(..., agencyName)`: agentlik qoidasi faqat o'sha agentlik cheklariga; tartib: priority → do'kon qoidasi → agentlik qoidasi → uzunroq nom. calculateDeal, discountLimitsFor, do'kon daftari (ledger) agentlikni uzatadi.
- Shaxzod: Variant online 20%, Variant offline 20% (egasi "Variant 20" dedi — ikkalasiga qo'yildi), Alif Online 26%, Alif Offline 22%, Imanum 25%. Eski cheklardan faqat #8276 o'zgardi (agent 110 000 → 302 500, foyda 742 500 → 550 000).
- Spravochnik → Provayderlar → "Do'konlar" ustuni: provayderga do'konlarni belgilash (`PUT /api/control/pairs/provider/:id`); qoida formasida "Agentlik" tanlovi.
- Spravochnikda egasi o'zgartirgan: "Variant" → "Variant online"; yangi do'konlar "Alif RB", "Split RB"; yangi provayder "Tbc".
- 25.11: 10.11 sverkasi — saytda 7 chek (jadvalda 5; +#8222, #8223 Qodir "chek yo'q"); egasi "ko'proq bo'lishi kerak" dedi — manbasi so'ralgan, javob yo'q. 09.11: jadvalda #3699, #3702, #3703 bor (ilgari o'chirilgan).

## 23.11 kech — YANDEX SPLIT (egasi; JONLIDA)
Provayder "Yandex Split" (egasi qo'shgan): agentga ulush YO'Q — diskont to'liq kompaniya foydasi (`calculation.service.ts` `isNoAgentProvider`, calculateDeal `noAgent`; minimal diskont cheklanmaydi, maks 45%);
agentlik va operator har doim "Apple" (`deals.routes.ts` `yandexAgency`, POST/PUT; forma ham avtomatik). Do'kon — faqat "Split RB" (egasi qo'shgan; juftlik jonliga yozildi, zaxira `backups/db-raw-db-2026-11-23T14-42-45-163Z.json`, `scripts/add-yandex-split-store-2311.ts`). Server+klient deploy. Ochiq savol: Split RB do'kon daftarida "bizga qarzdor" bo'lib yoziladi — to'g'rimi.

## 23.11 kech — DO'KONLAR TOZALANDI VA PROVAYDER → DO'KON FILTRI (egasi; JONLIDA)
Zaxira `backups/db-raw-db-2026-11-23T14-22-48-263Z.json`, `scripts/apply-store-cleanup-2311.ts --apply` (BIR MARTALIK), server+klient deploy (commit 55b8d02).
- YASHIRILDI (isActive=false, o'chirilmagan — cheklar, daftar, hisob-kitob joyida): Asosiy do'kon, Birzum, Boshqa, Denov, Green Bazar, Angren, Jizzax, Novza, Xusanboy. Bitimlar sahifasi filtrida ko'rinadi (`?all=1`).
- Nomi o'zgardi: Chilonzor → Media park Chilonzor, Samarqand → Media park Samarqand, Gorkiy → Media park Gorkiy.
- Juftliklar (Nazorat → Do'kon — provayder) va tekshiruv YOQILDI: Finsum → Qodir aka, Planet Phone; Alif Offline → Iman rebus, Media park Angren/Gorkiy/Chilonzor/Samarqand/qoratosh, Маргилон Медиа парк;
  Alif Online → Media park Gorkiy; Imanum → Iman rebus; Trust 1 → Trust. "Novza → Rebus" = Novza o'rniga "Iman rebus" (Novza cheklari KO'CHIRILMAGAN).
- Qoida (`dealChecks.service.ts` `storeProviderProblem`): juftligi bor provayder — faqat o'sha do'konlar; juftligi yo'q provayder (Variant, Paylater, Payme, Infin, 6 oylik Alif, Alif nasiya, Birzum) — hamma faol do'kon.
  Forma: `DealFormModal` `allowedStores` (`GET /api/control/pairs/map`), bitta bo'lsa avtomatik tanlanadi; tahrirda chekning o'z (yashirin) do'koni ro'yxatda qoladi.
- Egasiga yuborilgan: `backups/holat-2311.xlsx` (Samsung — 48 ochiq chek, xaridor/narx kutilmoqda; #8173 va #8188 da bir xil IMEI). Samsung cheklari saytda yopilMAGAN.

## 23.11 — REGISTRATOR XATOLARIGA QARSHI 9 BLOKLI VAZIFA (egasi spetsifikatsiyasi; ish davom etmoqda)
**Bajarildi va JONLIDA (server+klient deploy 23.11; commit'lar 0707343, e3c58f8, b690cee; GitHub'ga push QILINMAGAN):**
- **1-blok diskont chegarasi:** `calculation.service.ts` `discountLimitsFor`, `discountViolation`, `MAX_DISCOUNT_PCT` 45%, Green Bazar — diskont ANIQ ulush+5% (35%; men shunday tushundim, egasi savolga javob bermagan);
  `deals.routes.ts` `checkDiscount` (POST va PUT — PUT da faqat pul/do'kon/provayder o'zgarsa), `GET /api/deals/discount-rule`. Foiz spravochnikdan; qoida yo'q provayder → saqlanmaydi.
  Birzum 20% — `DEFAULT_COMMISSION_RULES` da faqat 23.11 dan (spravochnikka yozilmagan; eski 7 chek o'zgarmagan). Admin `overrideReason` (≥5 belgi) bilan o'tkazadi → AuditLog `OVERRIDE`.
- **5-blok:** tasdiqlangan chekni FAQAT ADMIN o'zgartiradi/o'chiradi (menejer/kassir ham yo'q), admin — `editReason` majburiy (400 `EDIT_REASON`); tarix `GET /api/deals/:id/history` (AuditLog'dan diff, `HISTORY_FIELDS`),
  klient `DealHistory.tsx` ("Batafsil"); pul maydoni o'zgarsa `notification.service.ts` `notifyAdmins` (Telegram/push — haqiqiy yuborish sinalmagan).
- **8-blok JONLI BAZAGA YOZILDI** (zaxira `backups/db-raw-db-2026-11-23T07-02-11-337Z.json`, `scripts/fix-block8-1123.ts --apply`, BIR MARTALIK; qayta dry-run 0, store/trust ledger dry-run 0):
  #8171 → Trust / Trust 1 (agent 2 800 000, foyda 4 480 000, Trust daftari +28 000 000, Novza qarzi o'chdi); Qodir aka qoldig'i 292 212 260 → 9 537 960:
  07.11 PAYMENT 179 081 300 ("07.11 gacha hisob-kitob", DDS'siz), TX-1075 57 692 000 to'lovga bog'landi (14.11 dagi "investitsiya" qarori bekor), 10.11 18 350 000 + 18 562 000 va 12.11 8 989 000 — DDS'da YO'Q, faqat daftarga (DDS'siz). Depozit 119 500 000 hisobga kirmaydi.
- **3 va 4-bloklar JONLIDA** (23.11 kunduzi; zaxira `backups/db-raw-db-2026-11-23T08-25-01-372Z.json`, `prisma db push --accept-data-loss` — faqat yangi bo'sh ustunda unique ogohlantirishi; commit'lar 7641def, 8de72ba; testlar 374/374):
  sxema `Deal.contractNumber @unique`, `actualPaidAmount/At/ById`, `staleNotifiedAt`, model `DealAttachment` (fayl bazada, Bytes, 3 MB), `DdsSource.DEAL_ROUNDING`.
  Yangi chekda majburiy: F.I.Sh., telefon (`normalizeUzPhone` → "+998 90 123 45 67" saqlanadi), shartnoma raqami (`normalizeContractNumber`, noyob), tovar — `deals.routes.ts` `requiredFieldsMissing`; admin `overrideReason` bilan o'tkazadi.
  Omborga qabulda IMEI (15 raqam + Luhn + noyob) — `dealChecks.service.ts` `warehouseImeiProblem`: inventory `/receive`, `/status`, deals POST/PUT; IMEI'siz tovar (kofe mashinka) ham — admin sabab bilan.
  Hujjatsiz tasdiq yo'q (`/approve` 400 `NO_ATTACHMENT`); `/api/deals/:id/attachments` (GET/POST/DELETE, `/:attId` fayl). Faktik summa: `POST /:id/actual-paid` (ADMIN/CASHIER/MANAGER/CFO, tasdiqdan oldin) yoki tasdiqlash oynasida;
  `ledger.approveDeal` chekni hisoblangan summa bilan, farqni "Yaxlitlash farqi" (DEAL_ROUNDING) qatori bilan yozadi (jami = faktik); bardosh AppSetting `payout_tolerance` (standart 100 000), oshsa 400 `PAYOUT_DIFF`.
  3 kundan ortiq PENDING/NEED_TO_BUY: `serializeDeal.isStale` (jadvalda qizil), `notifyStaleDealsOncePerDay` — `GET /api/deals` da kuniga bir marta (AppSetting `stale_check_ymd`), har chekka bir marta.
  Jonlida ko'z bilan tekshirilmagan; tasdiq kutayotgan eski cheklarga ham hujjat kerak.
- **2, 6, 7-bloklar JONLIDA** (23.11 kech; zaxira `backups/db-raw-db-2026-11-23T12-53-22-174Z.json`, db push — yangi jadval `StoreProviderPair`, ogohlantirishsiz; commit'lar 57dbc09, 1e8c2f3; testlar 376/376):
  menyu "Nazorat" (`/control`, `pages/ControlPage.tsx`, server `routes/control.routes.ts`, rollar ADMIN/MANAGER/CFO/COO/VIEWER): tovar kutish (`/api/control/awaiting-goods`), registrator xatolari (`/registrator-errors?month=`;
  xato = rad etilgan YOKI tasdiqdan keyin admin "Registrator xatosi" belgisi bilan tuzatgan — AuditLog UPDATE `_inputError`), juftliklar (`/pairs`, POST/DELETE, `/pairs/check` — AppSetting `store_provider_check`).
  Juftlik tekshiruvi O'CHIQ — egasi ro'yxatni (01.11 dan 48 juftlik, `scripts/report-store-provider-pairs.ts`) "Nazorat"da qo'shib, o'zi yoqadi. "Trust 1 faqat Trust do'koni" — `dealChecks.service.ts` `storeProviderProblem`, HAR DOIM.
  #8113 (Novza) va #8194 (Angren) — Trust / Trust 1 ga O'TKAZILDI (egasi "Ha, o'tkaz", 23.11; zaxira `backups/db-raw-db-2026-11-23T13-12-00-698Z.json`, `scripts/move-to-trust-1123.ts --deals=8113,8194 --apply`): agent/foyda/Trust daftari o'zgarmadi (provayder allaqachon Trust 1 edi), Novza 18 095 000 va Angren 14 040 000 xato do'kon qarzi o'chdi; store/trust ledger dry-run 0.
- **9-blok JONLIDA** (23.11 kech; zaxira `backups/db-raw-db-2026-11-23T13-28-18-133Z.json`, db push — yangi jadval `ReconciliationAct`; commit'lar 735db0d, 16db7b5; testlar 384/384):
  "Nazorat → Sverka" (ADMIN/CFO/MANAGER): `services/reconciliation.service.ts` (`parseStatement` — .xlsx/.csv, sarlavha qatori va ustun taxmini; `matchStatement` — shartnoma → IMEI → summa+sana ±3 kun;
  4 ro'yxat: matched/mismatched/providerOnly/oursOnly), `routes/control.routes.ts` `/api/control/recon` (+ `/parse`, `/:id`, `/:id/file`). Solishtiriladigan summa — bizda yechilgan limit (faqat tasdiqlangan cheklar).
  Haqiqiy Trust Excel fayli bilan SINALMAGAN — egasidan namuna so'ralgan. **Spetsifikatsiyaning 9 bloki hammasi jonlida.** GitHub'ga push qilinmagan.
Deploy buyrug'i avtomatik ruxsat tizimida to'xtashi mumkin — egasidan aniq "chiqar" so'raladi. Jonli Neon ba'zan birinchi ulanishda "Can't reach" beradi — qayta urin.

## ENG YANGI HOLAT — 2026-11-21 (yangi suhbat SHU YERDAN boshlasin)
**Hammasi JONLIDA va GitHub'da** (`main`, oxirgi push 21.11). Server va klient oxirgi deploy 20.11 kech. Repo hali PUBLIC (egasi biladi).
Pastdagi bandlar sana bo'yicha tarix; ziddiyat bo'lsa KEYINGI sanali band ustun. "Jonli bazadagi hozirgi holat (15.11)" va undan pastdagi raqamlar ESKIRGAN — raqam kerak bo'lsa bazadan qayta o'qi.

**16–20.11 da qilingan asosiy ishlar (har birining tafsiloti pastda):** Qodir aka Alif 5% / Finsum 6%; Sheets sinxronlashi avariyasi tiklandi va bitim sinxronlashi O'CHIRILDI; Anvarga noto'g'ri ko'chgan cheklar qaytarildi;
Trust = to'liq limit (16% bizning foyda); yangi sotuv oynasi (model kartochkalari); operator ulushi Asadbek/Nazirbek 1%, Davlatbek 0.7%; #8107 bo'lindi (kofe mashinka #8168);
REGISTRATURA roli (hamma cheklarni ko'radi, faqat limit va mijozga to'lov, tahrir/o'chirish yo'q, agentni MAJBURIY tanlaydi); "Sotuvchi" → "Registrator"; admin'dan boshqa HAMMA rol cheki tasdiq kutadi;
operator uchun agent/operator avtomatik; rasxod va tovar holati tanlovi faqat adminda; har tovarga narx + tovarlab sotish (chek avtomatik bo'linadi); telefonda akkauntdan chiqib ketish tuzatildi.
Hisobotlar (Google Sheets, egasining Drive'ida): umumiy 20 varaq `14KKcAD96HWbs4IvLDheG8VB0Ni2vooYzM-dLrR9kgqI`, DDS `1iUlfIsPicFqqZhiu0y2iqtjpRrV5Nco1vQ6SSlj58bE`, Umirzoq `1f0aFxEFuBR39z9saeYgGBKPGshQNRHVzyfmgVyXxSWM`.

**EGASIDAN JAVOB KUTILAYOTGAN ISHLAR (21.11 holatiga):**
1. Daftar — to'ldirish jadvali `1IZop4peXDJtrP3hqz77bNxDR1iuqYJ4tITVbNKtu8TA` (19 chek: pul tushgani, qurilma narxi, sotuv narxi) hali to'ldirilmagan.
2. Ombor A18 — egasi "omborda 5 ta bo'lishi kerak" dedi, saytda 4 ta; Umirzoqqa berilgan 14 telefon yoki qo'ldagi A18 larning IMEI'lari kerak (№58 sotuvda #8133 A18 IMEIsiz; 357245681543849 va …575262 hech bir chekda yo'q).
3. Kiritilmagan xarajat/kirimlar va FAKT summalar (naqd, karta) — DDS'da naqd −177 950 450, karta −54 729 620 (boshlang'ich qoldiq va ko'p kirimlar yo'q). OPEX'dagi "Xasan" kategoriyasi (54 372 000) nimaligi.
4. Anvar bilan nima hal qilinadi ("Ишончни ҳал қилиш, Анвар"); "Ishonch" = Trust deb olingan.
5. Operator o'zining kutilayotgan chekini TAHRIRLASA eski forma (agent/operator tanlovi bilan) ochiladi — yopilsinmi.
6. Eski: Qodir aka TX-1062/TX-1060; Umirzoq TX-1031 (3 000 000); Birzum ulushi; #8110/#8121 operatori; manfiy komissiyalar (#3640, #8094, #3730); eski 2 tovarli cheklarda tovar narxlari yo'q.
**Tekshirilmagan (jonlida login qilib ko'rilmagan — parol kiritish menga taqiqlangan):** Registratura sahifasi va registrator akkaunti, admin formasidagi "Registrator" ro'yxati, tovarlab sotish, operator ulushi, token tuzatishi (egasi 20.11 kech "token xato" dedi → tuzatildi, tasdig'i kelmagan).
**Ikkinchi qurilma (egasi, 21.11):** MacBook'ni ham ulamoqchi. Ko'rsatma berilgan: papkani fleshka/AirDrop bilan ko'chirish (`node_modules`siz; `.env*`, `backups/`, `.vercel`, `agent_logins.local.txt` git'da YO'Q), u yerda "yangi kompyuter (MacBook), loyihani sozlab ber" deydi.
Mac'da: `npm install` (client, server), `git pull`, `backups/prod-env.sh` yo'llarini tekshir, Vercel/GitHub login, ixtiyoriy Postgres.app + lokal bazani tiklash; PowerShell yo'q — bash ishlat. claude.ai GitHub connector uchun repo: `lazizxon702/finmodel`.
Qoida: bir qurilmada ish tugagach push, ikkinchisida boshlashdan oldin pull; jonli bazaga yozish — bitta asosiy qurilmadan.
**Saboqlar (16–20.11):** (1) jonli ma'lumotni zaxiradan tiklashda DealItem va boshqa bog'liq jadvallardagi egasi o'zgarishlarini ham tekshir (16.11 da 3 ta omborga qabul yo'qoldi); (2) kirish/token kodini o'zgartirganda server YONIQ holatda sahifani qayta ochib 401 yo'qligini tekshir;
(3) `npx vercel` natijasini yashirma — "Aliased" qatorini ko'r; (4) hisobot fayllari bir martalik surat — Drive'dagi mavjud faylni yangilab bo'lmaydi, har safar yangi fayl; (5) egasi hisobotlarni BITTA faylda, alohida varaqlarda xohlaydi;
(6) bash'da `node -e "..."` ichiga teskari tirnoqli matn yozma — bash uni buyruq deb bajaradi; matnni Write bilan faylga yozib, o'sha faylni ishga tushir.

**16.11 (egasi "Ha, 01.11 dan" va "Ha, yoz va chiqar" dedi; JONLIDA, commit yo'q):** Qodir aka do'konida ALIF orqali (online/offline/nasiya) bizning foyda 5%, Finsum va boshqalar 6%;
ulush 22% va agent foydasi o'zgarmaydi. Kod: `calculation.service.ts` `QODIR_ALIF_PROFIT_RATE`, `qodirProfitRate` (resolveCommission ichida, spravochnik qoidasidan ham ustun — Spravochnikda ko'rinmaydi). Testlar 339/339.
Zaxira `backups/db-raw-db-2026-11-16T07-29-18-879Z.json`; recalc-deals --apply --skip-store-ledger: 36 bitim (foyda 264 307 630 → 261 303 930), backfill-store-ledger --apply: 36 yozuv; ikkalasi qayta dry-run 0; server deploy.
Qodir aka HOZIR: berishi kerak 258 714 260, to'langan 9 800 000, qoldiq 248 914 260 (pastdagi 15.11 raqamlari eskirgan). O'qish skripti: `scripts/report-qodir-providers.ts`.
Egasining 16.11 ish ro'yxati (bugun bitishi kerak): Daftar plyus-minus va to'liq to'g'rilash; Ishonch (Trust)/Anvar; xato arizalarni yo'qotish; kiritilmagan xarajat/foyda; fakt summalar bilan tenglashtirish — hammasi egasi ma'lumotini kutadi.
Angren/Novza telefonlari, xolodilnik, Isfandiyor puli — egasi: "bularning aloqasi yo'q, qo'shma".

**16.11 AVARIYA — Sheets sinxronlashi 199 bitimni buzdi (TIKLANDI, egasi "o'zing to'g'rilab ber" dedi):** 16.11 12:52 (Toshkent) da Google Sheets → sayt bitim sinxronlashi ishlagan;
"Сделки_и_Склад" varag'iga ustun qo'shilgani uchun (sinxronlash ustunni TARTIB RAQAMI bilan o'qiydi: `sheetsSync.service.ts` getCell(24) tovar, getCell(29) agentlik) 199 eski bitimda agentlik = holat so'zi ("Надо покупать"...),
operator = agent nomi, tovar = raqam, foyda 0, holat NEED_TO_BUY bo'lib qolgan; o'chirilgan #3699/#3702/#3703 qayta yaratilgan; 6 soxta agentlik, 30 operator yozuvi, 97 xaridor paydo bo'lgan. DDS/kassa buzilmagan.
Tuzatish: `sync.routes.ts` `DEALS_SYNC_DISABLED = true` (webhook/cron/qo'lda — bitim sinxronlashi O'CHIRILGAN, DDS sinxronlashi va dry-run ishlaydi; server deploy qilingan);
zaxira `backups/db-raw-db-2026-11-16T08-14-11-354Z.json` (buzilgan holat), tiklash manbai `db-raw-db-2026-11-16T07-29-18-879Z.json`; `scripts/restore-after-sheets-sync-1611.ts --apply` (BIR MARTALIK, QAYTA ISHLATMA): 199 bitim tiklandi,
3 bitim va soxta yozuvlar o'chirildi; keyin recalc-deals --apply (36 Qodir/Alif), qayta dry-run 0, do'kon daftari dry-run 0. Hozir: 260 bitim, kompaniya foydasi 264 053 930, agent 123 378 796.
SINXRONLASHNI QAYTA YOQMA — avval ustunlarni SARLAVHA bo'yicha o'qiydigan qil va sarlavha mos kelmasa to'xtaydigan himoya qo'sh. Kim ishga tushirgani aniqlanmagan (webhook yoki "Sinxronlash" tugmasi).
O'qish skriptlari (xavfsiz): `report-db-diff.ts <zaxira>` (hamma jadval; DIQQAT — User jadvalida parol maydonlarini ham chiqaradi), `report-deal-diff.ts`, `report-deal-changes.ts`, `report-daftar.ts`, `report-trust-anvar.ts`.
Daftar to'ldirish jadvali (egasi to'ldiradi): `1IZop4peXDJtrP3hqz77bNxDR1iuqYJ4tITVbNKtu8TA`. Trust: 34 chek, 8 tasi Anvarniki; DDS'da "Ишонч" so'zi bor (TX-1015, TX-1020) — "Ishonch" = Trustmi, egasidan so'ralgan, javob yo'q.

**REGISTRATURA roli (egasi, 16.11; JONLIDA — zaxira `backups/db-raw-db-2026-11-16T09-58-58-963Z.json`, `prisma db push` (enum qiymati), server+klient deploy; jonlida login qilib tekshirilmagan):**
o'zi kelgan mijozlarga chek uradigan xodimlar. Egasi qarorlari: agent ulushi HECH KIMGA — kompaniya foydasida qoladi; loginni FAQAT admin ochadi ("Registratura" sahifasi, `/registratura`);
xodim butun Registratura cheklarini ko'radi; tahrirlash/o'chirish tugmalari UMUMAN yo'q; admin tasdiqlaydi. Kod: `Role.REGISTRATURA`; `calculation.service.ts` `REGISTRATURA_AGENCY_NAME`, `isRegistraturaAgency`,
`DealCalculationInput.agencyName` (calculateDeal: agent 0, ulush foydaga qo'shiladi); `access.service.ts` (`createdBy.role`); `deals.routes.ts` `dealWriteDenial` + POST (agentlik "Registratura", operator = xodimning Agent yozuvi, sotuvchi = xodim);
`team.service.ts` `ensureRegistraturaRecord`; `routes/registratura.routes.ts` (`/api/registratura/staff` GET/POST/PUT, ADMIN); klient `pages/RegistraturaPage.tsx`, `dealUtils.ts` `isRegistratura`. Testlar 344/344.
**16.11 kech (egasi; JONLIDA):** Registratura xodimi Bitimlar sahifasida HAMMA cheklarni ko'radi (`deals.routes.ts` `scopedDealWhere` — faqat shu yerda keng; `dealScopeWhere` o'z jamoasi bo'lib qoladi: ombor/qarzdorlar/KPI ochilmaydi);
pul ustunlaridan FAQAT yechilgan limit va xarid xarajati — qolgani serverdan 0 bo'lib ketadi (`maskDealForRole`, `maskTotalsForRole`, `financeHidden`); eksport va AI — 403. Klient: `DealsTable`/`DealsSummary`/`DealDetailModal` `hideFinance`. Testlar 346/346.
Avvalgi "butun Registratura cheklarini ko'radi" qarori shu bilan ALMASHTIRILDI.
**Anvar (16.11):** 14.11 dagi apply-team-sheet 8 chekni (operatori "Anvar" yozilgan, lekin sotuvchisi boshqa) Jahongir/Farida/Davlatbekdan Anvar agentligiga ko'chirgan edi — XATO (sellerName tekshirilmagan).
Egasi 4 tasini qo'lda, qolgan 4 tasini `scripts/move-anvar-deals-back-1611.ts --apply` qaytardi (zaxira `db-raw-db-2026-11-16T09-42-13-869Z.json`): #3745→Jahongir/Muborak, #3748→Jahongir/Marjona, #8101→Jahongir/Shahlo, #8098→Farida/Farida. Anvarda 20 chek qoldi.

**TRUST QOIDASI HAL BO'LDI (egasi, 16.11: "16% — bizning foyda"; JONLIDA — zaxira `backups/db-raw-db-2026-11-16T11-10-29-582Z.json`, `scripts/resync-trust-ledger.ts --apply` 35 yozuv, qayta dry-run 0, server+klient deploy):**
Trust bizga har chek uchun TO'LIQ yechilgan limitni beradi; 16% — bizning foyda (misol #8134: limit 7 000 000, sarf 5 880 000, foyda 1 120 000). Trust daftaridagi qarz = `calcTrustReceivable` (to'liq limit);
`calcTrustDebt` / `Deal.trustDebtAmount` (limit × 16%) — bu Trust DAROMADI (P&L), o'zgarmagan. Hozir: Trust berishi kerak 376 700 000, bergan 250 000 000, qoldiq 126 700 000. Yuqoridagi/pastdagi "Trust −190 848 000" va "formulani taxmin qilma" yozuvlari ESKIRGAN.
"Ishonch" = Trust deb olindi (egasi alohida tasdiqlamagan); Anvar bilan nima hal qilinishi — javobsiz.
**Yangi sotuv oynasi (egasi, 16.11; JONLIDA):** ombor tovarlari model bo'yicha katta kartochkalarda, "Nechta sotasiz?" (− / + / Hammasi), "IMEI bo'yicha tanlash"; `saleTypes.ts` `groupStock`, `NewSaleModal.tsx`.
**Ombor A18 (16.11, OCHIQ):** tiklash (restore-after-sheets-sync-1611) 12:29–12:52 orasida egasi skanerlagan 3 chekning omborga qabulini ham qaytarib yuborgan (#3740 ← 357245681543849, #3736 ← 357245681575262, #3732 ← 352857626041203) —
saboq: tiklashda DealItem o'zgarishlariga ham qarash kerak edi. Keyin #3736/#3740 ga boshqa IMEI skanerlangan (…922291, …389193). Egasi: omborda 5 ta A18 bo'lishi kerak, #8160 (16.11) ga tegma; saytda 4 ta (#3736, #3740, #8124, #8122-IMEIsiz). 5-chi qaysi chek — egasidan so'ralgan.
**To'liq hisobot (egasi, 16.11):** Google Sheets `10_EYgxOYl1AtARSAShECS34rspcuyrp4CZPoxNnH4BQ` — 9 varaq (Xulosa, Hamma bitimlar, Omborda, Kelmagan tovar, Sotilganlar, Xaridorlar qarzi, Bizga qarzdorlar, Agentlar ulushi, Pul harakati);
`scripts/report-full-xlsx.ts <fayl.xlsx>` (faqat o'qiydi). "Biz kimga qarzmiz" hisoblanMAGAN: agentga to'lovlar saytda agentlik bo'yicha yozilmagan — egasidan so'ralgan.
**#8107 bo'lindi (egasi, 16.11 kech; JONLIGA YOZILDI — zaxira `backups/db-raw-db-2026-11-16T12-31-33-999Z.json`, `scripts/split-deal-8107-coffee.ts --apply`, BIR MARTALIK):**
#8107 = faqat iPhone 18 Pro Max 256 Burgundy (limit 22 800 000, tannarx 17 784 000; Umirzoq, sotuv №5, 21 176 000, foyda 3 392 000); YANGI #8168 = Kofe mashinka (limit 8 000 000, tannarx 6 240 000),
sotuv №59 → xaridor "Media park qoratosh", 570$ × 11 950 = 6 811 500 naqd (TX-1227), foyda 571 500. Tannarx usuli (egasi): chek tannarxi − shu modelning boshqa chekdagi tannarxi (#3639). Jami summalar o'zgarmagan;
recalc va do'kon daftari dry-run 0. Chek xarajati DDS yozuvi (#8107, 22 792 000) bo'linmagan.
**Operator ulushi — yangi jamoalar (egasi, 16.11; JONLIDA, bazaga yozilmaydi):** Asadbek 1%, Nazirbek 1%, Davlatbek 0.7% — YECHILGAN LIMITDAN (egasi bazani aniq aytmagan, Jahongir bilan bir qatorda yozgan — shunday olindi),
bonussiz (`monthlyLimitThreshold: 0`), agent foydasidan AYRILMAYDI (faqat ko'rsatiladi); Jahongir o'zgarmagan (0.5%, 500 mln dan oshsa 0.7%). `calculation.service.ts` `OPERATOR_SHARE_RULES`; izoh `team.share_hint_flat`;
tekshiruv `scripts/report-operator-shares.ts`. Testlar 345/345. Bu 14.11 dagi "FAQAT Jahongir jamoasi" qarorini kengaytiradi.
**20.11 — TOVAR NARXI VA TOVARLAB SOTISH (egasi; JONLIDA, bazaga yozilmaydi):** bitta chekda 2+ tovar bo'lsa har biriga narx yoziladi (`DealItem.price`, "Tovar narxi (tannarx)"); operator taxminiy kiritadi —
sayt faqat NISBATNI oladi va chek tannarxini shu nisbatda bo'ladi (`calculation.service.ts` `splitItemCosts`; narxsiz — teng bo'linadi, `estimated`). Narx yo'q bo'lsa OGOHLANTIRADI, lekin saqlaydi (egasi tanlovi).
Sotuv oynasida ko'p tovarli chek tovarlab chiqadi (`saleTypes.ts` `buildSaleUnits`, `buildSaleSelection`); bitta tovar sotilsa chek AVTOMATIK ikkiga bo'linadi (`services/dealSplit.service.ts` `splitDealByItems` — #8107/#8168 dagi qo'lda bo'lishning umumiy ko'rinishi;
`POST /api/sales` `partial: [{dealId, itemIds}]`); ombor javobida `items[].costShare/costEstimated`. Cheklov: bitta qatorga yozilgan "A57 2ta" birga sotiladi; har bo'linishda cheklar soni +1. Eski cheklarda tovar narxlari yo'q.
**20.11 — REGISTRATOR VA CHEK FORMASI (egasi; JONLIDA — zaxira `backups/db-raw-db-2026-11-20T09-51-21-022Z.json`, `prisma db push` (`Deal.registratorId`), server+klient deploy; jonlida login qilib tekshirilmagan):**
"Sotuvchi" → "Registrator": registrator o'zi kiritsa avtomatik o'zi; operator/agent kiritsa maydon YO'Q (kerak emas); admin Registratura akkauntlaridan tanlaydi (`GET /api/registratura/options`, `registratorId`). Eski cheklarda `sellerName` matni qoladi.
Registrator akkauntida "O'zimning cheklarim" (`?mine=1` — registratorId yoki createdById) va "Hamma bitimlar". ADMIN'DAN BOSHQA HAMMA ROL cheki endi PENDING_APPROVAL (`initialApprovalStatus`; menejer/kassir/omborchi ham) —
admin tasdiqlaganda chek xarajati DDS'ga o'zi yoziladi; formadagi "rasxodga qo'shish" va "Tovar holati" tanlovi faqat adminda (boshqalarda holat majburan PENDING).
Operator chek kiritganda agentlik va operator tanlanmaydi — o'z agenti va o'zi avtomatik (`team.service.ts` `ensureOperatorRecord`, `GET /api/deals/my-defaults`); agent — agentlik o'ziniki, operatorni o'z agentligidan tanlaydi. Testlar 352/352.
Ochiq: operator o'zining kutilayotgan chekini TAHRIRLASA eski forma (agent/operator tanlovi bilan) ochiladi.
**20.11 kech (egasi; JONLIDA):** REGISTRATOR chek kiritganda AGENTNI MAJBURIY tanlaydi (operator — ixtiyoriy, shu agentlikdan); agent ulushi odatdagidek tanlangan agentga yoziladi, registraturaga ulush YO'Q,
registratorga agent ulushi/foyda ko'rinmaydi. Bu 16.11 dagi "registrator cheki 'Registratura' agentligiga, agent ulushi kompaniyada qoladi" qoidasini ALMASHTIRADI (eski qoida kodi — `isRegistraturaAgency` — eski/qo'lda shunday yozilgan cheklar uchun qolgan;
"Registratura" agentligi registrator formasidagi ro'yxatda ko'rsatilmaydi). `deals.routes.ts` POST: REGISTRATURA uchun `agencyId` bo'lmasa 400 "Agent tanlanishi shart"; `DealFormModal` `err_agency_required`.
**20.11 kech (egasi: "28% dan urilgan chek 28% da hisoblanishi kerak"; JONLIDA):** registrator endi "Xarid xarajati" O'RNIGA "Mijozga to'lov" (limit − diskont %, foizi bilan) ko'radi; xarid xarajati (= mijozga + agent ulushi; Imanumda har doim limit − 25%) unga yuborilmaydi. Bazadagi hisob to'g'ri edi — xato faqat ko'rsatishda. `deals.routes.ts` `HIDDEN_FINANCE_FIELDS` (calculatedAmount, purchaseDiscountPct ochiq; totalPurchaseCost yashirin). Bu 16.11 dagi "faqat limit va xarid xarajati" qarorini ALMASHTIRADI.
**20.11 — TELEFONDA AKKAUNTDAN CHIQIB KETISH TUZATILDI (egasi; JONLIDA, faqat klient):** sabab — `AuthContext.tsx` da `/api/auth/me` HAR QANDAY xatoda (internet uzilishi, 503, vaqt tugashi) `logout()` chaqirardi.
Endi akkauntdan FAQAT server 401 qaytarsa chiqiladi (interceptor); boshqa xatoda keshdagi foydalanuvchi (`localStorage['finmodel_user']`) bilan ilova ochiq qoladi va `/me` fonda qayta so'raladi (2s → 30s).
Token muddati 30 kun (`auth.routes.ts`). DIQQAT (20.11 xatosi, tuzatilgan): keshdagi foydalanuvchi bilan sahifalar DARHOL ochiladi, shuning uchun `Authorization` sarlavhasi provayderning ILK renderida (useState initsializatorida) qo'yilishi SHART — useEffect'da qo'yilsa bolalar so'rovi tokensiz ketib 401 oladi va foydalanuvchi chiqib ketadi (jonlida ~1 soat shunday bo'ldi). Saboq: kirish kodini o'zgartirganda server YONIQ holatda sahifani qayta ochib, 401 yo'qligini ham tekshir. Lokalda sinalgan: server o'chiq holatda sahifa qayta ochilganda akkaunt ochiq qoldi. Yana chiqib ketsa — qurilma turi va brauzer/bosh ekran ilovasi ekanini so'ra (iPhone Safari 7 kunda sayt ma'lumotini o'chiradi).
**DDS to'liq hisoboti (egasi, 20.11):** Google Sheets `1iUlfIsPicFqqZhiu0y2iqtjpRrV5Nco1vQ6SSlj58bE` — 10 varaq (Xulosa, Hamma yozuvlar, Kirimlar, Chiqimlar, Naqd kassa, Karta, Hisob-raqam, Kategoriyalar, Kunlar, Kim bo'yicha);
`scripts/report-dds-xlsx.ts <fayl.xlsx>` (faqat o'qiydi). 20.11: 271 yozuv, kirim 1 453 002 350, chiqim 1 435 682 420; kassa: naqd −177 950 450, karta −54 729 620, hisob-raqam 250 000 000 (yozuvlar bilan mos).
Naqd va karta MANFIY — DDS'da boshlang'ich qoldiq va ko'p kirimlar yo'q, chek xarajatlari esa tasdiqlashda avtomatik yozilyapti; egasiga aytilgan.
**Umirzoq hisoboti (egasi, 16.11 kech):** Google Sheets `1f0aFxEFuBR39z9saeYgGBKPGshQNRHVzyfmgVyXxSWM` — 6 varaq (Xulosa, Cheklar va tovarlar, Sotuvlar, Qarzi bor sotuvlar, To'lovlar, Modellar);
`scripts/report-buyer-xlsx.ts <fayl.xlsx> [xaridor]` (faqat o'qiydi, istalgan xaridor uchun). 16.11: 52 sotuv, 61 chek, 80 dona; narx 510 887 000, bergan 459 621 500, qarz 51 265 500; tannarx 465 558 420, foyda 45 328 580.
DDS'da Umirzoq nomi bilan kirimlar 462 622 100 — sotuvlarga yozilganidan 3 000 600 ko'p (TX-1031 3 000 000 + 600; egasidan so'ralgan, javob yo'q).
**UMUMIY HISOBOT — hammasi bitta faylda (egasi, 16.11):** Google Sheets `14KKcAD96HWbs4IvLDheG8VB0Ni2vooYzM-dLrR9kgqI` (20 varaq). Yangilash: uchta skript (`report-full-xlsx`, `report-finance-xlsx`, `report-stores-xlsx`) →
`scripts/merge-xlsx.ts <chiqish> <a> <b> <c> --skip="Pul harakati" --first="Xulosa,..."` → Drive'ga YANGI fayl (mavjudini yangilab bo'lmaydi). Egasi hisobotlarni bitta faylda, alohida varaqlarda xohlaydi.
**Moliyaviy hisobot (egasi, 16.11):** Google Sheets `1zTyj_Bv8PIwLCNyO8vhp1tE10d6wADGjvAI8GxX_1Fs` — P&L, Pul oqimi, Balans, Debitor/kreditor, DDS (kategoriya / kun / yozuvlar);
`scripts/report-finance-xlsx.ts <fayl.xlsx> [start] [end]` — saytning `/api/finances/summary` hisobini jarayon ichida chaqiradi (sahifa bilan bir xil raqamlar). 01–16.11: bitimlar foydasi 286 798 720, OPEX 165 874 950, sof foyda 120 923 770;
balans MOS EMAS (farq 538 097 780: Qodir aka/do'konlar qarzi aktivga kirmaydi, DDS to'liq emas); OPEX'da "Xasan" kategoriyasi 54 372 000 — nimaligi egasidan so'ralgan.
**5 varaqli hisobot (egasi, 16.11):** eng yangisi `1bY6g6GpA3c7z25-wzjJhAfvK8cVCqV4QPpa0eMFfoGk` (Trust to'g'ri qoida bilan); eskisi `11pB272YMfZNpi9baDEblZxrAdTVVzKMEs_iZApMmP2M` — Qodir aka / Daftar / Trust / Iman / Novza alohida varaqlarda; `scripts/report-stores-xlsx.ts <fayl.xlsx>` (faqat o'qiydi) → xlsx → Drive'ga yangi fayl (mavjud faylni yangilab bo'lmaydi).
Taxminlar (egasi tasdiqlamagan): "Iman" = do'konlar Iman + Iman rebus; "kelgan" = Omborda/Yo'lda/Sotildi/To'liq emas, "qolgan" = Kutilmoqda/Olish kerak; Trust uchun 3 variant ko'rsatilgan.

Shubhali cheklar hisoboti (16.11): `scripts/report-suspicious-deals.ts` → `backups/suspicious-deals-1611.txt`. Egasi: #3547/#3551 va #3614/#3625 (bir xil summa, bir operator) — HAQIQIY, takror emas, o'chirilmaydi.
Javobsiz: 6 ta IMEI bir nechta chekda; Birzum ulushi (7 chek, agentga 20%, foyda 0); #8110, #8121 operatori; zarar bilan sotilgan #8107, #3729, #3654, #8115; "Sotildi" narxi 0: #3638, #3644.

**Jonli bazadagi hozirgi holat (15.11 kech o'qilgan):**
- **Umirzoq (xaridor):** 52 sotuv, jami 510 887 000, bergan puli 459 621 500, QARZI 51 265 500 (№58 sotuv 41 459 670; #8123 5 205 080; #8128 4 600 750).
  Yangi to'lov — DDS → "Yangi operatsiya" → Kirim → "Umirzoq" tugmasi (eng eski chekdan ayiradi, kassaga kirim yozadi).
- **Qodir aka:** 37 chek (01–11.11), limit 311 569 000, bizning 6% foyda 18 694 140, u berishi kerak 261 717 960, to'langan 9 800 000, qoldiq 251 917 960.
  DDS'da hisobga OLINMAGAN ikki kirim bor: TX-1062 17 925 000 ("Кодир ака расчет болди 07.11 гача") va TX-1060 10 000 000 ("карзни берди") — egasidan so'ralgan, javob yo'q.
- **Daftar (`/daftar`):** 19 chek — Denov 16, Jizzax 3; hammasi 1-bosqichda (narxlar kiritilmagan), #3644 "Sotildi" lekin narxsiz. Novza KIRMAYDI.
- **Trust:** 34 chek, limit 369 700 000, sayt qarzni 16% = 59 152 000 deb hisoblaydi, Trust 250 000 000 bergan (TX-1202) → qoldiq −190 848 000.
  Bu noto'g'ri ko'rinadi: Trust bitta chek uchun bizga qancha berishi kerak (to'liq limit / limit−16% / faqat 16%) — egasidan so'ralgan, javob YO'Q. Formulani TAXMIN QILMA.
- **Kassa:** naqd 135 606 600; karta −21 425 950; hisob-raqam 250 000 000. DDS to'liq emas: 04–10.11 chek to'lovlari yozilmagan, boshlang'ich qoldiq yo'q;
  #8099 va #8100 chek to'lovi ikki marta yozilgan (TX-1095/TX-1170, TX-1096/TX-1169; jami 7 434 050) — egasi "tegma" dedi.
- **Omborda:** #3649, #3653 (iPhone 16) — egasi buyrug'i bilan Umirzoq sotuvidan qaytarilgan.
- **Rollar:** Kuzatuvchi (VIEWER) endi hamma bitimni ko'radi, o'zgartira olmaydi (login `kuzatuvchi` jonlida bor; parolini yangilash aytilgan).

**Egasi javobini kutayotgan savollar:**
1. Trust bitta chek uchun bizga qancha beradi (yuqorida).
2. Qodir aka: TX-1062 va TX-1060 to'lovmi; "07.11 gacha hisob-kitob bo'ldi" degani 07.11 gacha qarz yopilganimi.
3. Umirzoq: DDS'dagi TX-1031 (05.11, 3 000 000) ham uning qarzidan ayrilsinmi.
4. Operatori yozilmagan cheklar #8110, #8111, #8121; #3730 (saytda Asadbek/Manzura, jadvalda Apple).
5. Jadvalga tenglashtirishdan qolgan 3 ta manfiy komissiya (#3640, #8094, #3730) — manfiyga ruxsatmi.
6. Git commit / GitHub push qilinsinmi (repo holati: 2 kunlik ish commit qilinmagan).

**Bir martalik skriptlar (QAYTA ISHLATMA):** `move-sold-to-umirzoq.ts`, `apply-buyer-payments.ts`, `fix-umirzoq-1511.ts`, `apply-team-sheet.ts`, `merge-operator-duplicates.ts`.
Qayta ishlatsa bo'ladiganlar (avval dry-run): `recalc-deals.ts`, `backfill-store-ledger.ts`, `set-sale-prices.ts --set=<chek>:<so'm>`, `cancel-sale-payments.ts --sale=N`, `backup-db-raw.ts`.

**Egasining Google Sheets fayllari (men yaratganlar, uning Drive'ida):** agentlar hisoboti `15zJF7cqOdLQWZwWhg7-hCQ1_lWQ-DV6fbM8SZQHrJfc`; Qodir aka jadvali `1ZAAIG8YTwcluiBTny7TylX7dIjP7Jh1QTRcninQO8jA`;
Daftar `1I_ocdVVgp5NZQZC9v21IJ0P6fJIv18wMt_GcpJIfAWs`; Umirzoq narxlari (to'ldirilgan) `1OsyxOsAcuGPIZKPzEeXjiT-_6PDLU0JZUAI4LueWG4I`. Mavjud Sheets ichini tahrirlab bo'lmaydi — faqat yangi fayl yaratiladi.
Egasining manba jadvallari: "Фин модел" `1Xas4V79zUAOQGx0ZePPd-VwhhARE3-nsq98rL9vEvUo` (Сделки_и_Склад gid 909576334, ведомость gid 1421385214, "Daftar" varag'i), jamoalar `1zHW8R0PKYB6_T4MQgQs6rNlYZRRarIsbCj5PtaheWC8`.

**Ish uslubi bo'yicha saboqlar (15.11):** hisobot/formula TAXMIN QILINMAYDI — avval raqamli misol bilan tugmali savol; jonli bazaga yozish faqat egasining ANIQ "ha"si bilan
(boshqa savolga javob ruxsat emas); har yozishdan oldin zaxira + dry-run; bazadagi IMEI ma'lumoti chala — IMEI bo'yicha taxminiy bog'lama.

## YANGI SUHBAT UCHUN — qayerda to'xtadik (2026-11-14, kechki sessiya)
**Holat (14.11, egasi buyrug'i bilan): KOD JONLIDA** — zaxira `backups/db-raw-db-2026-11-14T02-24-06-211Z.json`, jonli bazaga sxema qo'shildi
(`prisma db push`), Vercel `server` ga VAPID_* qo'shildi, server va klient deploy qilindi. **Commit QILINMAGAN** (ishchi papkadan deploy), GitHub'ga push yo'q.
**Jonli MA'LUMOT YOZILDI (14.11, egasi "Ha, yoz" dedi; zaxira `backups/db-raw-db-2026-11-14T02-31-34-036Z.json`):** seed-commission-rules,
merge-references, recalc-deals (176 bitim, `--skip-store-ledger` bilan; qayta dry-run: 0 o'zgarish), create-operator-logins (42 yaratildi, 1 bog'landi,
`backups/operator_logins.2026-11-14T02-35-10-071Z.txt`). `backfill-store-ledger --apply` ham bajarildi (zaxira `db-raw-db-2026-11-14T02-37-40-338Z.json`; 38 yangi + 1 yangilandi, jami 53 yozuv,
do'konlar bizga 369 663 040; qayta dry-run: 0 o'zgarish). **HALI YOZILMAGAN:** `move-checks-to-dds` (egasi 2 ta qo'lda kiritilgan chiqim haqida javob bermagan).
Quyidagi ro'yxat — o'sha kungi dry-run tavsifi: `seed-commission-rules` (18 eski → 18 yangi qoida,
"Variant offline" provayderi yaratiladi), `merge-references` (Payletar→Paylater, Tursunquruva Shaxlo→Tursunqulova Shahlo), `recalc-deals`
(243 tadan 176 bitim; foyda 20 784 221 → 227 695 180, agent 127 890 946 → 118 041 246; `--default-rules` bilan ko'rilgan), keyin `backfill-store-ledger`
(seed'dan KEYIN dry-run qil), `create-operator-logins` (42 yaratiladi, 1 bog'lanadi; agent Jamoa sahifasini ochsa ham avtomatik yaratiladi).
Seed qilinmaguncha jonlida yangi bitimlar ESKI spravochnik qoidalari bilan hisoblanadi (Qodir aka foydasi 22%, Imanum 22%, Green Bazar 35%).
Jonli bazada eski "Qodir aka to'lovi" yozuvlari yo'q (tekshirildi).
- **14.11 kunduzi (egasi buyrug'i bilan, hammasi JONLIDA, commit yo'q):**
  - Login sahifasi qayta bezatildi (`LoginPage.tsx`, `BrandMark animated`, `index.css` `.fm-login-*`, `.fm-logo-*`, `.fm-mascot*`; `auth.greeting_*` kalitlari) — klient deploy qilingan.
  - Takror operatorlar tuzatildi (zaxira `backups/db-raw-db-2026-11-14T10-28-54-309Z.json`, `scripts/merge-operator-duplicates.ts --apply`,
    hisobot `scripts/report-duplicate-users.ts`): BITTA agentlik ichidagi kirill/lotin juftlari (13 ta) birlashtirildi — lotincha Agent yozuvi qoldi,
    26 bitim ko'chdi, 12 ta "…2" login va `farida2` o'chirildi; turli agentlardagi bir xil ismlar loginiga agent qo'shildi (`ruxsora_asadbek`, `xosila_jahongir` …).
    **Egasi qoidasi: TURLI agentlardagi bir xil ismli operatorlar (Sevinch Jahongirda / Nazirbekda / Davlatbekda) boshqa-boshqa odam — HECH QACHON birlashtirilmaydi;
    bitta agent ichidagi kirill/lotin juftligi — bitta odam.** (Bu oldingi "operator ismlariga tegilmaydi" qarorini shu doirada almashtiradi.)
  - `team.service.ts`: agentning o'zi nomidagi Agent yozuviga operator logini ochilmaydi; login band bo'lsa `ism_agent` beriladi — server deploy qilingan.
  - Takror qayta paydo bo'lmasligi uchun: `calculation.service.ts` `personNameKey` (kirill = lotin, x = h) — bot (`bot.routes.ts`), Sheets sinxronlashi
    (`resolveAgent`) va spravochnik (agent qo'shish/tahrirlash) operatorni BITTA agentlik ichida shu kalit bilan qidiradi; `team.service` ham shuni ishlatadi.
    Testlar 334/334. Server deploy qilingan (14.11).
- **14.11 kechqurun (egasi "Ha, yoz va chiqar" dedi; JONLIDA, commit yo'q):**
  - Jamoalar egasining Google jadvali ("Agentar": xodim → rahbar, fayl `1zHW8R0PKYB6_T4MQgQs6rNlYZRRarIsbCj5PtaheWC8`) bo'yicha tartibga keltirildi:
    `scripts/apply-team-sheet.ts --apply` (zaxira `backups/db-raw-db-2026-11-14T12-22-27-315Z.json`, hisobot `backups/apply-team-sheet-apply-*.txt`).
    Anvarning 8 bitimi → Anvar agentligi; Xasan → Jahongir jamoasi (agentlik "Xasan" o'chirildi); Iroda (Jahongir) → Davlatbek; Хосила (Asadbek) → Jahongirdagi Xosila;
    "Нафиса" → "Nafisa"; "Ozoda" agentligi yaratildi; 35 ta operator spravochnikka qo'shildi. Summalar o'zgarmagan. Qayta dry-run: 0 o'zgarish.
    Nazirbekdagi "Рухсора" (#3549) — egasi: agent Nazirbek, operator Ruxsora (alohida odam, Nazirbekda qoladi). "Сугдиена" va "Sug'diyona" haqida egasi "boshqa-boshqa" dedi (men shunday tushundim) — BIRLASHTIRILMAYDI.
  - **Operator ulushi (FAQAT Jahongir jamoasi, egasi qarori):** har bitimning YECHILGAN LIMITIDAN 0.5% (Muyassar 155 900 000 → 779 500; egasi avval "agent foydasidan" variantini tanlab, keyin tuzatdi — limitdan);
    operatorning OYLIK yechilgan limiti 500 mln dan oshgan QISMIGA 0.7%; agent foydasidan ayrilmaydi, faqat ko'rsatiladi.
    Kod: `calculation.service.ts` `OPERATOR_SHARE_RULES`, `operatorShareRuleFor`, `calcOperatorShares`; `team.service.ts` `PeriodStats.operatorShare`;
    `/api/team/operators|summary|my-summary` (`operatorShareRule`); `TeamPage` "Operator ulushi" ustuni. Testlar 337/337. Jonli sahifa ko'z bilan tekshirilmagan.
  - **Anvar (egasi qarori, 14.11 kech):** agentlar ro'yxatida ALOHIDA qator bo'lib turadi, lekin uning cheklaridan agent foydasi HECH KIMGA hisoblanmaydi.
    Faqat HISOBOT darajasida: `calculation.service.ts` `NO_AGENT_COMMISSION_AGENCIES`, `isNoCommissionAgency`, `reportAgentAmount` —
    `/api/agents/deals` (totals, items), `/api/agents/commission-summary`, `/api/deals/totals` (totalAgentAmount). Saqlangan `Deal.agentAmount` / tannarx O'ZGARMAGAN.
    Operator (Jahongir jamoasi) Bitimlar sahifasida agent summasi o'rniga "Mening ulushim" ko'radi (`/api/deals` `operatorShare`, `/api/deals/totals` `operatorShare`).
  - **Jadval ("Фин модел" ведомость) bilan solishtirish 01–10.11:** bitim soni/limit/mijozga — to'liq mos (187 / 1 278 469 000). Agent foydasi farqi sabablari (egasi javobi kutilmoqda):
    Green Bazar jadvalda 35% (saytda 30), 7 ta Variant bitimi jadvalda oflayn 22% (saytda onlayn 27), "Iman daftar" foizi yo'q (#3728 agentga 30% ketgan), jadvalda manfiy komissiya bor (#3640, #8094).
  - **Jadvalga tenglashtirish (egasi: "jadval hisoboti bilan sayt to'g'ri chiqishi kerak"; JONLIGA YOZILDI 14.11 kech — zaxira `backups/db-raw-db-2026-11-14T14-03-21-013Z.json`, seed-commission-rules --apply (22 qoida), recalc-deals --apply --skip-store-ledger (53 bitim; qayta dry-run 0; do'kon daftari dry-run 0 o'zgarish), server+klient deploy; Anvar qoidasi va operator jadvali ham chiqdi):**
    manba — "Фин модел" jadvali, varaq Сделки_и_Склад (gid 909576334; 01–11.11, 202 chek; ID 3597, 3633–3636 jadvalda takror — saytda ular #8066, #8093, #8094, #8096, #8097).
    Chekma-chek: limit va mijozga — 202/202 mos. `DEFAULT_COMMISSION_RULES` ga sanali qoidalar (`SHEET_PARITY_END_YMD = 2026-11-11`): Green Bazar 35 (12.11 dan 30),
    Variant 22 (12.11 dan 27), Iman daftar 22 (faqat 11.11 gacha), Infin Bank 22 (12.11 dan 15). Jonli dry-run (`recalc-deals --default-rules`): 53 chek, agent 129 293 246 → 123 731 796.
    Tartib: zaxira → `seed-commission-rules --apply` → `recalc-deals` dry-run/apply → deploy. Qoladigan farq 518 400: jadvalda MANFIY agent komissiyasi (#3640 −278 400, #8094 −60 000, #3730 −180 000), saytda 0 — egasi hal qiladi.
    Jadvalning "Фойда" ustuni boshqa formulada (Qodir aka to'liq 22%, tovarli bitimda 0) — kompaniya foydasi tenglashtirilMAGAN.
  - **Qodir aka (egasi, 14.11 kech):** DDS'dagi "Инвистиция Кодир ака" (09.11, 57 692 000, TX-1075) — ALOHIDA investitsiya, uning chek qarzini yopishga HISOBLANMAYDI.
    "Qodir aka prixod" (11.11, 9 800 000, TX-1159) — qarzga to'lov, lekin kategoriyasi "Qodir aka to'lovi" emas, shuning uchun do'kon daftariga tushmagan (egasidan so'ralgan, javob yo'q).
    08–14.11: 11 chek, Qodir aka beradi 79 463 160. Do'kon daftari 10.11 dan boshlanadi — 01.11 dan boshlansinmi, javob yo'q.
  - **Daftar "Ha" qoidasi (egasi, 14.11 kech; JONLIGA YOZILDI — zaxira `backups/db-raw-db-2026-11-14T18-48-55-441Z.json`, recalc-deals --apply --skip-store-ledger: 33 bitim, qayta dry-run 0, do'kon daftari 0 o'zgarish; server+klient deploy):** FAQAT provayder Imanum (Imanium) VA do'kon Denov yoki Jizzax.
    Boshqa hamma holatda Daftar "Ha" bo'lmaydi; qo'lda belgilash va Sheets ustuni e'tiborga olinmaydi. Kod: `calculation.service.ts` `isDaftarDeal` (calculateDeal ichida majburiy),
    `sheetsSync.service.ts` dealFields, `scripts/recalc-deals.ts` endi isDaftar/extraDaftar/totalExtraBalance ni ham yozadi. Jonli dry-run: 33 bitim Ha → Yo'q
    (Novza/Imanum 25, Iman 3, Iman rebus 2, Planet Phone 1, Samarqand 1, Denov/"Iman daftar" 1), 18 ta "Ha" qoladi; kompaniya foydasi 252 105 473 → 337 344 473.
    Ochiq: "Iman daftar" provayderi Imanum hisoblanadimi (#3728, Denov)? Bitim formasidagi Daftar tugmasi endi ta'sir qilmaydi (olib tashlash/avtomatik qilish kerak).
  - **"Daftar boshqa, Qodir boshqa" (egasi, 14.11 tun; JONLIGA YOZILDI 15.11 — zaxira `backups/db-raw-db-2026-11-14T19-12-40-964Z.json`, backfill-store-ledger --apply 36 yozuv, link-qodir-payments --apply 1 kirim, qayta dry-run 0; Qodir aka: DEBT 37 ta 261 717 960, PAYMENT 9 800 000; deploy qilingan):** bitim formasidan Daftar tugmasi olib tashlandi
    (faqat avtomatik ko'rsatkich: Imanium + Denov/Jizzax); menyu/sarlavha "Qodir aka daftari" → "Qodir aka hisob-kitobi". Qodir aka hisobi 01.11.2026 dan
    (`QODIR_LEDGER_START_YMD`; boshqa do'konlar 10.11 dan qoladi). "Qodir aka prixod" kategoriyasi endi Qodir to'lovi deb taniladi; mavjud TX-1159 (9 800 000) ni
    `scripts/link-qodir-payments.ts` bog'laydi. Jonli dry-run: backfill-store-ledger 36 yangi yozuv (do'konlar qarzi 444 411 040 → 696 721 840), link 1 ta kirim.
    Yozilgach Qodir aka qoldig'i: 261 717 960 − 9 800 000 = 251 917 960. Investitsiya (TX-1075) bog'lanMAYDI.
  - **Daftar sahifasi (egasi, 15.11; SAYTGA CHIQARILGAN, jonli sahifa ko'z bilan tekshirilmagan):** `/daftar` — "Daftar Denov" va "Daftar Jizzax" alohida bo'limlar (Qodir aka bu yerga kirmaydi).
    Ko'rsatkichlar: tovar olingan, sotilgan, foyda (+kutilayotgan), tovar olish kerak, qoldiqlar (olinmagan tovar, ombordagi tovar, xaridor qarzi) + cheklar jadvali.
    Server: `routes/daftar.routes.ts` (`GET /api/daftar-reports?startDate&endDate`), `calculation.service.ts` `daftarStage`, `summarizeDaftar`. Klient: `pages/DaftarPage.tsx`,
    `i18n/modules/daftar.ts`, Sidebar/App yo'nalishi. Taxminlar (egasi tasdiqlamagan): tovar summasi = yechilgan limit; PENDING/NEED_TO_BUY = "olish kerak", IN_WAREHOUSE/IN_TRANSIT = omborda, SOLD/MONEY_RECEIVED = sotilgan.
    Egasi "Qodir aka to'g'risidagi ma'lumotlaring to'g'ri" dedi (raqamlar tasdiqlandi), lekin Qodir hisobini jonliga yozishga hali aniq "yoz" demagan.
  - **DAFTAR — ANIQ QOIDALAR (egasi savol-javobda tasdiqladi, 15.11; avvalgi "taxminlar" BEKOR). Egasi: "nimaga taxmin qilgansan, aniq hisobotlar bilan ishlashimiz kerak" — hisobot formulasini HECH QACHON taxmin qilma, avval misol bilan so'ra.**
    Jarayon: 1) Daftardan chek uriladi — kompaniya o'z pulidan sarflaydi (mijozga berilgan + agent ulushi); 2) har chek bo'yicha Daftar ilovasida pul tushgani tekshiriladi;
    3) tushgan pulga qurilma olinadi — narxi QO'LDA kiritiladi (limitga teng bo'lishi shart emas); 4) qurilma sotiladi — sotuv narxi ham kiritiladi.
    Foyda/zarar = sotilgan narx − kompaniya sarflagani (misol: sarf 7 500 000, sotildi 9 000 000 → +1 500 000), FAQAT sotilgach; har chek bo'yicha alohida qurilma olinadi.
    Qoldiqlar: limit qoldig'i, ombordagi tovar, xaridorlar qarzi, pul qoldig'i (chek orqali avtomatik: tushgan − sarflangan).
    Kod (JONLIDA 15.11 — zaxira `backups/db-raw-db-2026-11-14T19-58-26-416Z.json`, `prisma db push` (3 ta nullable ustun), recalc dry-run 0 o'zgarish, server+klient deploy): `Deal.daftarMoneyAt`, `devicePurchaseAmount`, `devicePurchasedAt`;
    `calculation.service.ts` `daftarStage` (CHEQUE/MONEY/DEVICE/SOLD ← PENDING|NEED_TO_BUY / MONEY_RECEIVED / IN_WAREHOUSE|IN_TRANSIT / SOLD), `daftarSpent`, `daftarDealResult`, `summarizeDaftar`;
    calculateDeal: daftar foydasi endi SOTILGUNCHA 0 (ilgari "Pul tushdi"da kutilayotgan foyda berilardi); `routes/daftar.routes.ts`: GET + POST `/:dealId/money-received | device-purchased {amount} | back`
    (ADMIN, MANAGER, COO); sotish — mavjud Sotuv bo'limi orqali. Klient `pages/DaftarPage.tsx` qayta yozilgan. Testlar 338/338. Jonli sahifa ko'z bilan tekshirilmagan; 4-bosqich (sotish) sinalmagan.
  - **Daftar tarkibi (egasi 15.11 da uch marta tasdiqladi):** FAQAT do'koni Denov yoki Jizzax deb yozilgan cheklar, summasi 0 bo'lsa ham; NOVZA KIRMAYDI (egasining Google jadvalidagi "Daftar" varag'ida Novza 18 ta bor — shunga qaramay "Yo'q, faqat Denov/Jizzax" dedi). Provayder "Iman daftar" ham Imanium deb olinadi (#3728). Jonlida 19 ta chek: Denov 16, Jizzax 3 (zaxira `backups/db-raw-db-2026-11-14T20-24-45-564Z.json`, recalc 1 bitim, deploy). Sotilgan chekka qurilma narxi kiritish tugmasi qo'shilgan. Jonli bazaga yozishni egasining ANIQ "ha"sisiz boshlama — 15.11 da boshqa savolga berilgan javobni ruxsat deb olganimda tizim to'xtatdi.
  - **Umirzoq (egasi, 15.11; JONLIGA YOZILDI — zaxira `backups/db-raw-db-2026-11-15T13-37-59-539Z.json`, `scripts/move-sold-to-umirzoq.ts --apply`):** №5 sotuvdagi 14.11 naqd to'lov (TX-1199, 130 759 843) SOXTA edi — Umirzoq bermagan — o'chirildi (naqd kassa 123 066 443 → −7 693 400).
    52 ta telefon cheki (№5 dan 14 ta + xaridorsiz SOLD 15 ta + PARTIAL_AMOUNT 23 ta) har biri ALOHIDA sotuv bo'ldi: xaridor Umirzoq, DEBT, narx 0 (egasi "hozir 0 bilan yoz" dedi). №5 da faqat #8107 qoldi (26 906 880, qarz).
    Tegilmagan: №3 Saloxiddin, №4 Kochadan, #3638 (maishiy), #3717, #3644. KEYINGI QADAM: egasi IMEI bo'yicha sotuv narxlarini va Umirzoq bergan pullarni (sanasi bilan) beradi — narxlar har sotuvga kiritiladi, to'lovlar qarzdan ayriladi.
    Umirzoqning DDS'dagi haqiqiy kirimlari (Sheets'dan, sotuvga bog'lanmagan): TX-1007 9 310 000, TX-1022 7 100 000, TX-1041 59 750 000, TX-1069 52 325 000, TX-1077 124 877 500 = 253 362 500.
    DIQQAT: narx 0 bo'lgani uchun bu 52 chekning foydasi hozir −tannarx (jami −386 130 570; kompaniya foydasi jami −145 727 490). Narxlar kiritilguncha `recalc-deals --apply` ISHLATMA — u shu 52 chek foydasini "kutilayotgan foyda"ga qayta yozib yuboradi (sotuv yo'li va calculateDeal narx 0 da turlicha hisoblaydi). IMEI ro'yxati: Google Sheets `10mwghNaX6enphCXRWa1547NsiwH_d0QIDRgC42vOhXI`.
  - **Umirzoq narxlari (15.11):** egasi 37 ta IMEI narxini $ da berdi (kurs 11 950), "chekma-chek" dedi. Shubhasiz mos kelgan 5 chekka narx YOZILDI (zaxira `backups/db-raw-db-2026-11-15T13-59-37-567Z.json`, `scripts/set-sale-prices.ts --set=<chek>:<so'm>,... --apply`):
    #3698 5 198 250, #3726 12 428 000, #8101 5 198 250, #8123 6 871 250, #8128 4 600 750. Umirzoq qarzi hozir 61 203 380 (53 sotuv, to'lovlar hali bog'lanmagan).
    Qolgani egasi javobini kutadi — Google Sheets `1qbKn_DLU12-i0Y9n8hyaxWCwjwkRASYm0WbbV9b0if4`: 5 ta IMEI bazada takror cheklarda, 18 tasi bazada yo'q, 3 tasi ombordagi (sotilmagan) cheklarda (#8129, #8130), 33 ta Umirzoq chekida narx yo'q. Bazadagi IMEI ma'lumoti chala/xato — IMEI'ni TAXMIN bilan bog'lama.
  - **Umirzoq — narxlar to'liq kiritildi (15.11 kech; egasi "Ha, hammasini yoz" dedi; zaxira `backups/db-raw-db-2026-11-15T14-51-24-803Z.json`):** egasi Google Sheets `1OsyxOsAcuGPIZKPzEeXjiT-_6PDLU0JZUAI4LueWG4I` da 45 chek narxini $ da to'ldirdi (kurs 11 950; ikki tovarli chekda narxlar qo'shilgan) —
    `set-sale-prices.ts --apply`: 45 chek, 375 947 000. #3725, #8112 (1 dona, 2 narx) va #3727 (zarar) — egasi: "bozor narxi o'ynagan", jadvaldagidek yozildi. Bo'sh qolgan #3649, #3653 (iPhone 16) — egasi buyrug'i bilan omborga qaytarildi (IN_WAREHOUSE, sotuvlari o'chirildi).
    HOLAT: Umirzoq 51 ta sotuv, jami 437 150 380, olingan 0, qarz 437 150 380; narxi 0 sotuv qolmadi; kompaniya foydasi jami 287 416 010; naqd kassa −7 693 400.
    KEYINGI QADAM (egasi tasdig'i kerak): DDS'dagi 5 ta haqiqiy Umirzoq kirimini (253 362 500, sotuvga bog'lanmagan SYNC qatorlar) sanasi bo'yicha qarzdan ayirish → qoldiq 183 787 880. Avvalgi "recalc-deals ISHLATMA" ogohlantirishi endi kuchsiz (narxi 0 chek yo'q), lekin baribir avval dry-run qil.
  - **Umirzoq to'lovlari ayirildi (15.11 kech; egasi "jami 316 321 500 bergan" va "Ha, yoz" dedi; zaxira `backups/db-raw-db-2026-11-15T15-00-18-636Z.json`, `scripts/apply-buyer-payments.ts --apply`):**
    7 ta to'lov sotuvlarga SalePayment bo'lib yozildi (DDS'ga bog'lanmagan — pullar DDS'da allaqachon bor: TX-1007, 1022, 1034, 1030, 1041, 1069, 1077; kassa o'zgarmadi), eng eski chekdan taqsimlangan.
    DDS'da Umirzoq kirimlari jami 319 322 100 (ismi "Умирзок"/"Умурзок" ikki xil yozilgan); egasi summasiga TX-1031 (3 000 000) va 600 so'm kirmagan — egasidan so'ralgan.
    HOLAT: Umirzoq 51 sotuv, 437 150 380, olingan 316 321 500, QARZ 120 828 880 (37 chek PAID, 13 DEBT, 1 PARTIAL #3735). Skriptni QAYTA ishlatma (to'lov bor sotuvda xato beradi). Naqd kassa −7 693 400 (alohida tekshirish kerak).
  - **"Umirzoq" tugmasi (egasi, 15.11 kech; SAYTGA CHIQARILGAN, jonli sahifa ko'z bilan tekshirilmagan):** DDS kirim formasida qarzi bor har bir xaridor uchun tugma (ism + qarz). Bosilsa: kirim kassaga tushadi va shu xaridor qarzidan ENG ESKI chekdan boshlab ayriladi (egasi tanlovi).
    Server: `sale.service.ts` `listBuyerDebts`, `payBuyerDebt` (`addSalePaymentInTx` — har bo'lak oddiy sotuv to'lovi: SalePayment + DDS kirimi "Sotuv №X — ... qarz qaytarilishi"), `sales.routes.ts` `GET /api/sales/buyer-debts`, `POST /api/sales/buyers/:buyerId/payment` (PAYMENT_ROLES; summa > qarz → 400).
    Klient: `DdsFormModal.tsx` (tugmalar, kategoriya yashiriladi), `DdsPage.handleCreated` (`ddsPage.saved_buyer`), i18n `ddsPage.buyer_pay_*`. Lokalda bitta sotuvda sinalgan (ortiqcha summa rad etiladi, qarz kamayadi); bir nechta sotuvga taqsimlash faqat kod bo'yicha (jonli skript bilan bir xil tartib). Testlar 338/338.
  - **Umirzoq — 15.11 kechki tuzatish (egasi "chiqarvor bularni" dedi; zaxira `backups/db-raw-db-2026-11-15T15-54-21-189Z.json`, `scripts/fix-umirzoq-1511.ts --apply`, BIR MARTALIK):**
    egasi o'zi №58 sotuv (10 chek, 79 467 500) kiritdi va tugma orqali 51 000 000 (13.11) + 92 300 000 (14.11) to'lov qildi; qarz 9 805 830 chiqdi, u 51 265 500 kutgan edi.
    Sabab: №58 kiritilganda "to'langan" maydoniga 47 190 550 yozilgan (TX-1203, Umirzoq bermagan) va #8107 da eski narx 26 906 880 turgan. Tuzatildi: TX-1203 o'chirildi, #8107 narxi 21 176 000, ortiqcha 5 730 880 to'lov №58 qarziga ko'chirildi.
    HOLAT: Umirzoq 52 sotuv, narx 510 887 000, olingan 459 621 500 (316 321 500 eski + 143 300 000 tugma orqali), QARZ 51 265 500 (#8128 4 600 750; #8123 5 205 080; №58 41 459 670). Naqd kassa 135 606 600.
    Saboq: yangi sotuv formasidagi "to'langan summa" maydoni kassaga kirim yozadi — egasi uni adashib to'ldirishi mumkin.
  - **Kuzatuvchi (VIEWER) — bitimlarni faqat ko'radi (egasi, 15.11 kech; SAYTGA CHIQARILGAN, jonlida shu rol bilan kirib tekshirilmagan):** Sidebar `ROLE_PERMISSIONS.VIEWER` ga `/deals` qo'shildi; `DealsPage` / `DealsTable` — "Yangi bitim" tugmasi VIEWER'ga ko'rinmaydi
    (tahrirlash/o'chirish/tasdiqlash tugmalari `dealPermissions` da avvaldan yashirin); server `deals.routes.ts` `denyViewer` — POST `/`, PUT `/:id`, DELETE `/:id` → 403. Lokalda sinalgan: ko'rish 200 (208 bitim), qo'shish/tahrir/o'chirish/tasdiqlash 403.
    Jonlida VIEWER foydalanuvchi bor: `kuzatuvchi` ("Nazoratchi / Investor") — paroli seed'dagi standart bo'lishi mumkin, egasiga yangilash aytilgan. Foyda/agent summalari VIEWER'ga ko'rinadi (egasi yashirishni so'ramagan). Ombor/Sotuv/Qarzdorlar ochilmagan.
- **Egasi qarorlari (14.11):** foyda = yechilgan limit − mijozga berilgan − agent foydasi (= limit × kompaniya ulushi). Ulushlar:
  Alif offline 22, Imanum 22 (03.11 gacha) / 25 (04.11 dan), Variant online 27 / offline 22, Alif online 27, Trust 1 16, Alif 6 oylik 35,
  Payme 20, Infinbank 15, Paylater online 27 / offline 22, Finsum 22. Do'kon qoidasi ustun: Qodir aka ulush 22 (bizga 6, unga 16),
  Green Bazar 30, Tursunqulova Shahlo 22, Trust 16. Diskontning ulushdan ortig'i — agentga (manfiy bo'lmaydi).
  Daftar "Ha" bitimida foyda "Pul tushdi" holatigacha 0. HAMMA eski bitimlar qayta hisoblanadi.
  **Qodir aka endi BIZGA qarzdor**: chek + agent ulushi + 6% foyda (3 qism); u bergan pul — KIRIM ("Qodir aka to'lovi" yoki "Do'kondan tushum"),
  ortig'i — depozit. Operator ismlariga (spravochnikdagi Agent yozuvlari) TEGILMAYDI, kirill/lotin juftlari birlashtirilmaydi.
  Spravochnikda Agency = login'li agent, uning Agent yozuvlari = operatorlari.
- **Kod (commit qilinmagan):** sxema — `CommissionRule.profitPercent/validFrom/validTo`, `User.agentId` (operator → Agent yozuvi), `WebPushSubscription`.
  `calculation.service.ts`: `resolveCommission`, `DEFAULT_COMMISSION_RULES` (yagona ro'yxat), `calcExpectedProfit`, `calcStoreDebtParts`,
  `summarizeLedger` (+`debtLeft`, `deposit`); `storeSettlementKind` endi Qodir uchun ham STORE_OWES. `ledger.service.ts`: `storeDebtPartsForDeal`.
  `sale.service.ts`: `computeDealProfitForStatus` (ombor holati o'zgarganda foyda qayta hisoblanadi). Spravochnik: hamma ro'yxatda tahrirlash/o'chirish
  (ishlatilgan yozuv yashiriladi, `?all=1`). Jamoa: `team.service.ts` `ensureOperatorsForAgent` (Agent yozuvlaridan operator loginlari avtomatik),
  `/api/team/operators?from&to&q`, `/team/summary`, `/team/my-summary`; operator o'zi kiritgan + `Deal.agentId` o'ziniki bo'lgan bitimlarni ko'radi.
  Bildirishnoma: Web Push (VAPID; `web-push@3.6.7`, `client/public/sw.js`, `services/webPush.ts`) — iPhone (bosh ekranga qo'shilgan sayt) va brauzer.
- **Yangi skriptlar (hammasi standart dry-run, `--apply`):** `seed-commission-rules.ts`, `recalc-deals.ts`, `create-operator-logins.ts`, `generate-vapid-keys.ts`.
- **Lokal bazada bajarilgan:** db push, seed-commission-rules, recalc-deals (157 bitim; foyda 10 036 761 → 191 576 460, agent 109 891 236 → 98 961 016),
  merge-references, backfill-store-ledger, create-operator-logins (42 login, `backups/operator_logins.*.txt`).
- **Jonliga chiqarish tartibi (faqat egasi buyrug'i bilan):** zaxira → `prisma db push` (`User.agentId` unique ogohlantirishi — yangi ustun, xavfsiz) →
  Vercel `server` ga `VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY/VAPID_SUBJECT` → deploy (server, klient) → `seed-commission-rules` → `merge-references` →
  `recalc-deals` → `backfill-store-ledger` → `create-operator-logins` (har biri avval dry-run, natijani egasiga ko'rsat). Jadval bo'lmasa `/api/notifications/status` 500 beradi.
- **Egasidan so'raladigan ochiq savollar:** (a) Qodir aka cheki DDS chiqimiga yozilsinmi (hozir yozilmaydi)? (b) Green Bazar / Shahlo ham chek + agent + foyda
  qarzdor bo'ladimi (hozir faqat chek)? (c) "Shaxlo", "Variant Shahlo" do'konlari = "Tursunqulova Shahlo"mi? (d) Birzum va "Iman daftar" provayderlari foizi (hozir 0)?
  (e) Sheets sinxronlashi qayta hisoblangan foydani ustidan yozishi mumkin — Sheets hali ishlatiladimi? (f) eski "Qodir aka to'lovi" CHIQIM yozuvlari jonli bazada bo'lsa
  ular endi teskari ma'noda — tekshir. (g) kirill/lotin operator juftlari ikkita login oladi (gulnur, gulnur2).
- **2-bosqich (egasi kelishgan, boshlanmagan):** Daftar bo'limi — daftar nomlari (Denov, Jizzax...), "tovar olish kerak" holati, olingan/sotilgan summa, hammasi DDS'ga.
- **Android push:** egasidan Firebase fayllari kerak (`docs/FIREBASE_SETUP.md`); rollar bo'yicha bildirishnoma rejasi: `~/.claude/plans/menga-buni-qanday-qilishni-valiant-snail.md`.

### Oldingi holat (14.11 ertalab — quyidagi 1–2-qadamlar yangi qoidalar jonliga chiqqandan KEYIN, yangi raqamlar bilan bajariladi)
- Kod: `main` da 2 ta yangi commit — `adedc1d` (do'kon daftari, Qodir aka daftari, cheklarni DDS'ga o'tkazish, DDS davr filtri) va
  `9867280` (ko'p tovarli sotuv). Ikkalasi JONLIGA CHIQARILGAN (baza sxemasi + server + klient). GitHub'ga push qilinmagan.
  CLAUDE.md dagi oxirgi tahrirlar commit qilinmagan.
- **Egasi javobini kutayotgan 1-qadam:** jonli bazada do'kon daftarini to'ldirish —
  `cd server && source ../backups/prod-env.sh && tsrun scripts/backfill-store-ledger.ts` (dry-run), keyin `--apply`.
  Dry-run (13.11): 46 yozuv, do'konlar bizga 320 035 030, biz Qodir akaga 8 399 250. Egasiga sodda tilda tushuntirilgan, "ha/yo'q" javobi kutilmoqda.
  To'ldirilmaguncha jonli saytda Do'konlar / Qodir aka daftari sahifalarida qarz 0 ko'rinadi. Yozishdan oldin yangi zaxira ol va dry-run'ni qayta ko'rsat.
- **2-qadam (alohida, shoshilma):** cheklarni DDS'ga o'tkazish (`move-checks-to-dds.ts`, dry-run: 30 bitim, 234 953 930 so'm, naqd kassa
  416 640 750 → 181 686 820). Oldin egasi DDS'dagi 10.11 dan keyingi, bitimga bog'lanmagan 2 ta qo'lda kiritilgan chiqimni (7 434 050 so'm,
  "Mijozga berilgan summa (Tovar xaridi)") qaysi bitimniki ekanini aytishi kerak — aks holda ikki marta yoziladi. Trust bitimlari cheklari savoli ham ochiq.
- **Tekshirilmagan:** jonli saytga login qilib yangi sahifalarni hech kim ko'rmagan; sotuv bo'yicha tuzatishlar brauzerda qayta sinalmagan.
  Egasi "ishlamayapti" desa — avval qaysi sahifa va xato matnini so'ra.
- **Ochiq biznes savollari:** pastdagi "Ochiq savollar" 7–12 bandlar (daftar boshlanish sanasi, Trust, ombor ko'chirishi, sotuv qaytarilishi va h.k.).
- **Egasi bilan ishlash uslubi:** texnik emas — qisqa, sodda, misol bilan tushuntir; vazifa oldidan aniqlashtiruvchi savollar ber (tugmali variantlar bilan);
  limitni tejash uchun ishni sub-agentlarga bo'l (kod o'rganish — Explore, server va klient — alohida, ko'rib chiqish — alohida).
Foydalanuvchi bilan muloqot va kod izohlari **o'zbek tilida (lotin)**.

## Loyiha
- Telefon/texnika muddatli savdo (nasiya limitini naqdlashtirish) kompaniyasining ichki ERP tizimi.
- `client/` — React 18 + Vite + Tailwind + Capacitor 6 (Android). `server/` — Express + Prisma 5 + PostgreSQL (Neon), TypeScript.
- Jonli manzillar: klient `https://finmodel-erp-uz.vercel.app`, server `https://server-ecru-three-97.vercel.app`
  (Vercel loyihalari `client` va `server`, GitHub'dan emas — `npx vercel --prod --yes` bilan har papkadan alohida deploy qilinadi).
- GitHub: `https://github.com/lazizxon702/finmodel.git` (`main`). Repo PUBLIC edi — egasiga Private qilish aytilgan, holatini tekshir.

## Qat'iy qoidalar (egasi bergan)
- **Push va deploy faqat egasining aniq buyrug'i bilan.** Avval lokalda ko'rsatiladi.
- Biznes qoidasi noaniq bo'lsa — taxmin qilma, so'ra.
- Kalit/parol/tokenlarni kodga, logga, chatga yozma. `.env*` fayllarni o'qima, faqat `process.env`.
- Jonli bazaga yozishdan oldin: zaxira → dry-run → natijani ko'rsat → keyin yoz.
- Takroriy biznes-mantiq faqat `server/src/services/calculation.service.ts` da; pul harakati faqat `ledger.service.ts` orqali.
- Prisma sxemasini faqat asosiy sessiya o'zgartiradi (sub-agentlar emas). Ikki agent bir faylga tegmasin.
- Fayllarni PowerShell `Get-Content/Set-Content` bilan qayta saqlama — UTF-8 buziladi. Edit/Write yoki node skripti ishlat.

## Muhit
- Windows, PowerShell asosiy. Git Bash'da `npx` YO'Q: `node node_modules/ts-node/dist/bin.js --transpile-only scripts/x.ts`
  yoki PowerShell'da `npx ts-node --transpile-only scripts/x.ts`.
- **Lokal baza:** kompyuterdagi PostgreSQL 17, baza `finmodel_dev`. `server/.env` lokalga qaragan.
  Jonli Neon sozlamalari `server/.env.neon-prod` da. Jonli bazaga ulanish uchun bash'da: `cd server && source ../backups/prod-env.sh`
  (DATABASE_URL ni eksport qiladi va `tsrun` funksiyasini beradi).
- Lokal ishga tushirish: `.claude/launch.json` (`server` :5000, `client` :5173).
- Lokal bazada jonli Google Sheets manzillari uzilgan (`scripts/local-safety.ts`) — lokal sinov haqiqiy jadvalga yozmaydi.
- Brauzerda lokal kirish (parolsiz): `scripts/dev-token.ts <username>` → JWT → `localStorage.setItem('token', ...)`. Faqat localhost bazada ishlaydi.
- `backups/` (gitignore): zaxiralar, dry-run natijalari. Jonli migratsiyadan oldingi zaxira: `backups/db-raw-prod-pre-migration-*.json`.
- `agent_logins.local.txt` (gitignore): JONLI agent parollari. Lokal bazaniki: `backups/agent_logins.lokal-baza.txt`.
- Lokal git'da `pre-clean-backup` tegi bor (ichida biznes ma'lumotli fayllar) — uni PUSH QILMA.

## Tekshiruv buyruqlari
- Server: `cd server; npx tsc --noEmit; npx vitest run` (252 test, fayllar ketma-ket — integratsion testlar lokal bazani ishlatadi).
- Klient: `cd client; npm run build; node src/i18n/check-keys.mjs` (uz/ru/en kalitlari bir xil bo'lishi shart).
- API tutun-sinovi: `server/scripts/smoke-api.ts`.

## Arxitektura (yangi qismlar)
- **Sxema:** `Role.AGENT`; `User.agencyId/parentAgentId/telegramLinkCode/initialPassword`; `Deal.approvalStatus` (PENDING_APPROVAL | APPROVED | REJECTED),
  `trustDebtAmount`, `items DealItem[]`; `DdsTransaction.source/dealId` (`@@unique([dealId, source])`); `AccountBalance`; `TrustLedgerEntry`; `DeviceToken`.
  Migratsiya papkasi yo'q — `prisma db push`.
- **calculation.service.ts:** Trust faqat aniq nom bo'yicha ("Trust", "Trust 1"), `calcTrustDebt` = yechilgan limit × 16%; `isQodirStore`; `calcCheckExpense`
  (Qodir aka cheki xarajatga olinmaydi); `calcAgentCommission` = limit × (xarid diskonti − agent foizi); `normalizeDealItems`; kanonik nomlar
  (`STORE/PROVIDER/AGENCY_ALIASES`); `formatTashkentDateTime`, `tashkentDayRange`.
- **ledger.service.ts:** `createDds/deleteDds` (hisob qoldig'ini yangilaydi; "Trust 1 daromadi" kirimi Trust qarzini kamaytiradi), `approveDeal/rejectDeal`,
  `createCheckExpenseInTx` (idempotent), `syncTrustDebtForDeal`, `rebuildAccountBalances`, `getTrustLedger`.
- **access.service.ts:** `dealScopeWhere` — OPERATOR faqat o'zi kiritgan; AGENT o'zi + jamoasi + o'z agentligi; `APPROVED_ONLY`.
- **Routelar:** `/api/trust`, `/api/team` (agent o'z operatorlarini boshqaradi), `/api/notifications`, `/api/deals/:id/approve|reject|expense-to-dds`,
  `/api/deals/kpi-details`, `/api/deals/pending-count`, `/api/agents/commission-summary`.
- **Parollar (egasi qarori):** ochiq matnda `User.initialPassword` da saqlanadi; ADMIN Foydalanuvchilar sahifasida, AGENT o'z operatorlarinikini Jamoa sahifasida ko'radi.
- **AI:** `ai.routes.ts`, Gemini `gemini-3.6-flash` (`GEMINI_MODEL` bilan almashtiriladi), kalit faqat `GEMINI_API_KEY`, kontekst bazadagi real raqamlar.
- **Klient:** dizayn tokenlari `client/src/index.css` + `tailwind.config.js`; umumiy komponentlar `components/ui/`; i18n `i18n/modules/*.ts`
  (uz/ru/en, `import.meta.glob`); hujjat `docs/DESIGN_SYSTEM.md`. Yorug' mavzu standart, to'q ko'k yon menyu, shriftlar Onest + Geologica.
  Bitimlar: `components/deals/` (`DealsSummary`, 12 ustunli `DealsTable`, `DealFormModal`, `DealItemsEditor`).
- **Skriptlar** (`server/scripts/`): `backup-db-raw.ts` (sxemaga bog'liq emas), `restore-db.ts` (faqat lokal), `backfill-ledger.ts`,
  `merge-references.ts`, `import-sheets-day.ts --date=DD.MM.YYYY`, `create-agent-logins.ts` — hammasi standart dry-run, `--apply` bilan yozadi.

## Do'kon daftari va cheklarni DDS'ga o'tkazish (2026-11-13; kod jonlida, ma'lumot to'ldirilmagan — yuqoridagi bo'limga qara)
- **Egasi qarorlari:** do'kon qarzi = bitimdagi mijozga berilgan summa (`calculatedAmount`); Qodir aka — BIZ unga qarzdormiz
  (cheki DDS xarajatiga tushmaydi), boshqa do'konlar — do'kon BIZGA qarzdor. Qarz DDS orqali yopiladi: "Qodir aka to'lovi"
  (chiqim, majburan COGS, `QODIR_PAYMENT`) va "Do'kondan tushum" (kirim, `storeId` majburiy, `STORE_PAYMENT`).
- **Sxema:** `StoreLedgerEntry` (DEBT/PAYMENT, `dealId @unique`, `ddsTransactionId @unique`), `DdsSource` ga 2 qiymat. Jonli bazaga qo'shilgan (13.11).
- **calculation.service.ts:** `STORE_LEDGER_START_YMD = '2026-11-10'` (daftar boshlanishi — bitta konstanta), `calcStoreDebt`,
  `storeSettlementKind` (WE_OWE | STORE_OWES | TRUST), `summarizeLedger`. Trust do'konlari do'kon daftariga kirmaydi.
- **ledger.service.ts:** `syncStoreDebtForDeal` (syncTrustDebtForDeal chaqirilgan hamma joyda), `getStoreLedger`, `getStoresReport`,
  `listPendingCheckExpenses` / `applyPendingCheckExpenses` (chek DDS'ga BITIM SANASI bilan yoziladi).
- **Routelar:** `/api/store-reports` (`/`, `/qodir`, `/:storeId`), `/api/dds/check-expenses/preview|apply` (ADMIN; apply `expectedCount/expectedTotal` mos kelmasa 409).
- **Klient:** `/stores`, `/stores/:id`, `/qodir-ledger` (`pages/StoresPage`, `StoreDetailPage`, `components/stores/`), DDS sahifasida davr filtri va
  `CheckTransferModal`, DDS formasida do'kon tanlash.
- **Skriptlar:** `move-checks-to-dds.ts --from=DD.MM.YYYY`, `backfill-store-ledger.ts` (ikkalasi standart dry-run, `--apply`).
  Lokal bazada `backfill-store-ledger --apply` bajarilgan (22 yozuv); cheklar lokalda ham hali o'tkazilmagan.
- **Jonliga chiqarish tartibi:** zaxira → `prisma db push` → deploy → `backfill-store-ledger` dry-run/apply → `move-checks-to-dds` dry-run/apply.
  Cheklarni o'tkazishdan oldin tekshir: shu davrda "Mijozga berilgan summa (Tovar xaridi)" kategoriyasida bitimga bog'lanmagan
  (qo'lda/Sheets'dan) DDS qatorlari bo'lsa, ikki marta yozilib qoladi.

## Ko'p tovarli sotuv (2026-11-13; jonliga chiqarilgan)
- **Egasi qarorlari:** bitta sotuv = bir nechta ombor qatori (bitim) bitta xaridorga; BITTA umumiy narx (bitimlarga `totalPurchaseCost` ga
  mutanosib taqsimlanadi); BITTA to'lov, qarz SOTUV bo'yicha; to'lov turi CASH / BANK_CARD / SETTLEMENT_ACCOUNT / DEBT (nasiya);
  omborga qaytarilganda tushum ham bekor bo'ladi. Alohida telefon (DealItem) darajasida sotish QILINMAGAN (tannarx faqat bitimda).
- **Sxema:** `Sale` (saleNumber, totalPrice, receivedAmount, debtRemainder, paymentType), `SalePayment` (manfiy = xaridorga qaytarilgan,
  `ddsTransactionId`), `Deal.saleId`, `DdsSource.SALE_PAYMENT`. Jonli bazaga qo'shilgan (13.11).
- **Kod:** `services/sale.service.ts` (`createSale`, `updateSale`, `addSalePayment`, `returnSale`, `applySaleToDeals` — bitimdagi sotuv
  maydonlarini sotuvdan ulush bo'yicha qayta yozadi), `routes/sales.routes.ts` (`/api/sales`, `/:id`, `/:id/payments`, `/:id/return`;
  rollar ADMIN, MANAGER, COO, SELLER; to'lovga + CASHIER, CFO). Taqsimlash: `allocateProportional/allocateCapped/allocateRefundByAccount`.
- **Himoya:** `saleId` bor bitim eski yo'llar bilan o'zgartirilmaydi (inventory sell/sale/status/transfer/receive, bitimni o'chirish, bot — 409);
  bitim tahriri va Sheets importi sotuv maydonlarini ustidan yozmaydi; sotuv to'loviga bog'langan DDS qatori alohida o'chirilmaydi.
- **Eski sotuvlar** (`saleId` yo'q) ro'yxatda `legacy: true` bitta tovarli sotuv bo'lib ko'rinadi va eski route'lar bilan ishlaydi.
- **Qaytarish:** butun sotuv — DDS qatorlari O'CHIRILADI; qisman — ortiqcha to'lov bugungi sana bilan chiqim (COGS) bo'lib qaytariladi.
- **Klient:** `components/sales/` (`NewSaleModal`, `SaleModals`, `SaleDetails`), `SalesPage` (ochiladigan qatorlar), `DebtorsPage` (`kind: SALE`).

## Jonli muhit holati (2026-11-13 yangilanishi)
- Egasi buyrug'i bilan jonliga chiqarildi: sxema (`StoreLedgerEntry`, `Sale`, `SalePayment`, `Deal.saleId`, yangi enum qiymatlari — faqat
  qo'shimcha), server va klient deploy (commit `9867280`). Zaxira: `backups/db-raw-db-2026-11-13T11-25-16-078Z.json`. GitHub'ga push QILINMAGAN.
- Jonli bazada HALI BAJARILMAGAN (egasi javobini kutadi): `backfill-store-ledger --apply` (dry-run: 46 yozuv, do'konlar bizga 320 035 030,
  biz Qodir akaga 8 399 250) va `move-checks-to-dds --apply` (dry-run: 30 bitim, 234 953 930; kassa 416 640 750 → 181 686 820).
  Diqqat: 10.11 dan beri shu kategoriyada bitimga bog'lanmagan 2 ta qo'lda kiritilgan DDS chiqimi bor (7 434 050) — ikki marta yozilmasin.
- Jonli saytga login qilib yangi sahifalar tekshirilmagan (faqat yo'llar va klient to'plami tekshirildi).

## Jonli muhit holati (2026-11-12)
- Deploy qilingan: server va klient. Jonli baza: sxema yangilangan, eski bitimlar to'ldirilgan (DealItem, Trust daftari, kassa qoldiqlari),
  dublikatlar birlashtirilgan (do'kon 22, provayder 16, agentlik 10), 5 agent logini (nazirbek, asadbek, farida, jahongir, macmobi).
- Vercel `server` env: `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SYNC_WEBHOOK_SECRET`.
  Yo'q: `TELEGRAM_BOT_USERNAME`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `CRON_SECRET`.
- Vercel'da Socket.IO ishlamaydi → jonli saytda real vaqt yangilanishi yo'q (lokalda bor).
- Jonli saytga login qilib ichki sahifalar hali hech kim tomonidan tekshirilmagan.

## Ochiq savollar (egasi javob bermagan — taxmin qilma)
1. **Imanum agent foizi:** kodda 03.11.2026 dan 25%, spravochnik qoidasida 22% (qoida ustun). Qaysi biri to'g'ri? 19 ta Imanum/Novza bitimi keyingi tahrirda 22% bilan qayta hisoblanadi.
2. **Agent ismlari:** 14 ta kirill/lotin juftlik (Гулнур/Gulnur, Шахло/Shahlo ...) birlashtirilsinmi?
3. **Omborchi** tasdiqlanmagan bitimni ko'rmaydi — shunday qolsinmi?
4. **Telegram bot:** avtorizatsiyasiz, DDS'ni ledger'siz yozadi (`telegram.bot.ts:~526`, `bot.routes.ts:~135`). Tuzatilsinmi?
5. **Bitim formasi:** tayyor qiymatlar (limit 10 000 000, yechilgan 2 800 000) olib tashlansinmi?
6. **Eski 99 bitim foydasi:** egasi "hozircha yo'q" dedi — qayta hisoblanmagan; P&L'da 41 052 100 so'mlik "Tuzatish" qatori turibdi.

7. **Do'kon daftari boshlanishi** 10.11.2026 deb qo'yilgan (egasi tasdiqlamagan) — undan oldingi bitimlar qarzga kirmaydi.
8. **Trust:** Trust do'konlari do'kon daftaridan chiqarilgan, lekin Trust bitimlari cheklari DDS xarajatiga yoziladi — ikkalasi ham tasdiqlanmagan.
   Provayderi Trust, do'koni oddiy bo'lgan bitim ham Trust qarzi (16%), ham do'kon qarzini oladi — shundaymi?
9. **Ombor ko'chirishi** (`inventory.routes.ts` transfer-accept) bitim do'konini o'zgartiradi, do'kon qarzi eski do'konda qoladi — ko'chsinmi?
10. **Sheets'dan kelgan "Do'kondan tushum"** qatorida do'kon yo'q — daftarga to'lov bo'lib tushmaydi; "Qodir aka to'lovi" ham Sheets'dan kelsa daftarni kamaytirmaydi (faqat COGS bo'ladi).
11. **Ortiqcha to'lov** cheklanmagan (qoldiq manfiy bo'lishi mumkin); CASHIER va MANAGER do'konlar hisobotida foydani ko'radi — shundaymi?

12. **Sotuv:** butun sotuv qaytarilganda eski DDS qatorlari o'chiriladi (yopilgan davr o'zgaradi) — o'rniga bugungi sana bilan teskari yozuv bo'lsinmi?
    Sotuv paytidagi to'lov DDS'ga bugungi sana bilan yoziladi (orqa sana bilan sotuvda ham) — sotuv sanasi bilan bo'lsinmi?
    Sotilgan bitim foydasi = narx ulushi − xarid summasi (Trust 16% / hamkor 5% bonussiz, eski sotuv yo'li kabi) — shundaymi?
    Tannarxi 0 tovar aralash sotuvda 0 narx ulushi oladi. Sotuv tahririda narx oshirilsa (boshqa qarzi yo'q xaridor) admin kodi so'ralmaydi.

## Ma'lum kamchiliklar / keyingi ishlar
- Eski sotuv va qarz to'lovi route'larida (`/api/inventory/:id/sell`, `/api/debtors/:id/payment`) rol tekshiruvi yo'q; yangi `/api/sales` da bor.
- Tor oynada (~1024px) Sotuv/DDS kartochkalaridagi uzun raqamlar sinadi; Bitimlar yig'ma panelining o'ng kataklari kesiladi; jadval biroz o'ngga suriladi.
- Lidlar, HR, Balans, Kunlik hisob, Moliyaviy model, bot sahifalari va modallar yangi dizaynda ko'z bilan tekshirilmagan.
- Android push: `google-services.json` + service account kerak (`docs/FIREBASE_SETUP.md`), APK qayta yig'iladi. Qurilmada sinalmagan.
- Haqiqiy Telegram bildirishnomasi, Sheets webhook va Trust to'lovi formasi (UI) jonli sinovdan o'tmagan.
- Bazada 14 ta summasi 0 bo'lgan bo'sh DDS qatori va #8095 "axlat" bitim bor.
- 9 ta komissiya qoidasi aynan takror. `seed.ts`, `bot.routes.ts`, `leads.routes.ts` eski dublikat nomlarni qayta yaratishi mumkin.
- `Balance`/`Daily` sahifalarida boshlang'ich oy `'2026-11'` qotirilgan.
- Telegram bot tokenlari ilgari kodda ochiq yozilgan edi (endi yo'q) — BotFather'da yangilash tavsiya etilgan.
