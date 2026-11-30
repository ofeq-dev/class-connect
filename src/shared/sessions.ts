/*
 * A Session is always named by its date and start time ("Tue 1 Dec 09:00", or "Today 16:00"),
 * never numbered (GLOSSARY: Session). Server and client both name Sessions with this.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue 1 Dec" for a YYYY-MM-DD date: calendar arithmetic only, so no time zone can shift it. */
export function sessionDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${d} ${MONTHS[m - 1]}`;
}

/** "Tue 1 Dec 09:00", or "Today 16:00" when `today` (YYYY-MM-DD) is the Session's date. */
export function sessionName(date: string, start: string, today?: string): string {
  return `${date === today ? "Today" : sessionDay(date)} ${start}`;
}
