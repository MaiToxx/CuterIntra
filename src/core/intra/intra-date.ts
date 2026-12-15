/**
 * A Date for a timestamp from the Intra or its APIs (intrapy, api.intra.42.fr).
 *
 * They send "YYYY-MM-DDTHH:MM:SS" without a timezone, meaning UTC. Append "Z"
 * only when the string has a time part and no offset, so that every card
 * agrees on the day (parsing it bare treats it as local time, off by one day
 * around midnight; appending "Z" blindly broke strings that had an offset).
 * Date-only strings are already UTC per the ECMAScript date format.
 *
 * The one place for this rule: the logtime calendar, the calendar feed and
 * the Agenda's guest lists each had their own copy before 1.26.2.
 */
export function parseIntraDate(dateStr: string): Date {
  const bare =
    dateStr.includes("T") && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(dateStr);
  return new Date(bare ? dateStr + "Z" : dateStr);
}
