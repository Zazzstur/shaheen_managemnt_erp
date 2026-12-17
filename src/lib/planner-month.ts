const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const PLAN_MAX = 2000;

export const WEEK_NAMES = [
  "First week",
  "Second week",
  "Third week",
  "Fourth week",
  "Fifth week",
  "Sixth week",
] as const;

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function currentMonth() {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${month}`;
}

export function weeksOfMonth(monthKey: string) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey);
  if (!match) {
    return [];
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2000 || year > 2100) {
    return [];
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthName = MONTH_SHORT[month - 1] ?? "";
  const weeks = [];
  let startDay = 1;
  while (startDay <= lastDay && weeks.length < WEEK_NAMES.length) {
    const weekday = new Date(Date.UTC(year, month - 1, startDay)).getUTCDay();
    const daysUntilSunday = weekday === 0 ? 0 : 7 - weekday;
    const endDay = Math.min(startDay + daysUntilSunday, lastDay);
    const range =
      startDay === endDay
        ? `${startDay} ${monthName} ${year}`
        : `${startDay} ${monthName} – ${endDay} ${monthName} ${year}`;
    weeks.push({
      week: weeks.length + 1,
      name: WEEK_NAMES[weeks.length],
      range,
    });
    startDay = endDay + 1;
  }
  return weeks;
}
