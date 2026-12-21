import { toIsoDate } from '../../../domain/reminders/schedule';

function formatRfcDate(date: Date): string {
  return date.toUTCString().replace('GMT', '+0000');
}

/**
 * Generates an in-memory sample `.mbox` export containing old noise, spam/promos,
 * a 2FA OTP email, and 3 actionable last-week emails so users can test Gmail Import
 * cleanly without exporting from Google Takeout first.
 */
export function createSampleGmailFile(refDate = new Date()): File {
  const daysAgo = (n: number, hour = 10) =>
    new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() - n, hour, 0, 0);
  const daysAhead = (n: number) =>
    toIsoDate(new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + n));

  const mbox = [
    // 1. Old email (22 days ago) -> skipped automatically by window filter
    `From newsletter@old-archive.example ${daysAgo(22).toDateString()} 09:00:00 +0000`,
    `Date: ${formatRfcDate(daysAgo(22, 9))}`,
    'Subject: Last month summary report',
    '',
    'Old newsletter from three weeks ago.',
    '',
    // 2. Promo blast -> dropped by List-Unsubscribe + promo filter
    `From promo@retailshop.example ${daysAgo(1).toDateString()} 11:00:00 +0000`,
    `Date: ${formatRfcDate(daysAgo(1, 11))}`,
    'List-Unsubscribe: <mailto:unsubscribe@retailshop.example>',
    'Subject: 40% OFF Weekend Flash Sale!',
    '',
    'Use promo code SAVE40 before midnight. Click here to unsubscribe.',
    '',
    // 3. OTP -> dropped by verification code filter
    `From security@bank-alerts.example ${daysAgo(1).toDateString()} 14:00:00 +0000`,
    `Date: ${formatRfcDate(daysAgo(1, 14))}`,
    'Subject: Your verification code is 738291',
    '',
    'Your one-time security code is 738291.',
    '',
    // 4. Actionable bill due in 3 days
    `From billing@cityelectric.example ${daysAgo(2).toDateString()} 15:00:00 +0000`,
    `Date: ${formatRfcDate(daysAgo(2, 15))}`,
    `Subject: Electricity Bill Due ${daysAhead(3)}`,
    '',
    `Your monthly electricity statement ($114.20) is due on ${daysAhead(3)} at 5:00pm before late fees apply.`,
    '',
    // 5. Flight check-in tomorrow
    `From check-in@united-airlines.example ${daysAgo(0).toDateString()} 08:00:00 +0000`,
    `Date: ${formatRfcDate(daysAgo(0, 8))}`,
    `Subject: Flight UA 418 Check-in opens ${daysAhead(1)} at 9:00am`,
    '',
    `Reminder: Online check-in for Houston to Denver opens ${daysAhead(1)} at 9:00am.`,
    '',
    // 6. Dentist appointment in 5 days
    `From office@brightsmile-dental.example ${daysAgo(3).toDateString()} 12:00:00 +0000`,
    `Date: ${formatRfcDate(daysAgo(3, 12))}`,
    `Subject: Dentist Cleaning Appointment ${daysAhead(5)} at 10:30am`,
    '',
    `Please arrive 10 minutes early for your dental cleaning on ${daysAhead(5)} at 10:30am.`
  ].join('\n');

  if (typeof File === 'function') {
    return new File([mbox], 'sample-gmail-export.mbox', { type: 'text/plain' });
  }
  const blob = new Blob([mbox], { type: 'text/plain' });
  return Object.assign(blob, {
    name: 'sample-gmail-export.mbox',
    lastModified: Date.now()
  }) as unknown as File;
}
