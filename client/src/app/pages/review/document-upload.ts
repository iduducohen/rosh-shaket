const ALLOWED_EXT = /\.(pdf|png|jpe?g|webp|heic)$/i;
const ALLOWED_MIME = /^(application\/pdf|image\/)/i;

/** Rotating lines under the progress bar while a batch is checked; they only say things that are true. */
export const CHECKING_LINES = [
  'קוראים את הטקסט במסמך…',
  'מזהים אם זה תלוש, טופס 106 או דוח פנסיה…',
  'מאתרים את השנה והחודש…',
  'מחלצים שכר, הפרשות לקופות וימי חופשה…',
  'בתלוש, החודש מתמלא לבד. אין צורך לבחור אותו.',
  'אם משהו לא תואם, נציג את זה מיד אחרי הבדיקה.',
  'קובץ שכבר הועלה לא נשמר פעמיים.'
] as const;

/** How to photograph a page so it can be read. Shown under the upload area, and opened after a poor photo. */
export const PHOTO_TIPS = [
  'עדיף להעלות PDF: מהמעסיק, מאפליקציית השכר או מהאזור האישי בקופה. הוא תמיד חד.',
  'מניחים את הדף שטוח על שולחן, בלי קפלים, וכל הדף נכנס לתמונה כולל הפינות.',
  'מצלמים באור יום או באור אחיד, בלי פלאש ובלי צל של היד או של הטלפון.',
  'מחזיקים את הטלפון ישר מעל הדף ולא באלכסון, ומחכים שהמיקוד יתייצב לפני הצילום.',
  'בודקים בתצוגה שאפשר לקרוא את הסכומים. אם צריך לקרב כדי לראות אותם, צלמו שוב.',
  'תלוש או דוח של כמה עמודים: מצלמים כל עמוד בנפרד, או סורקים לקובץ אחד.'
] as const;

/** The reports that show what actually reached the fund. All are checked the same way. */
export const PENSION_KINDS = [
  {
    key: 'annual',
    title: 'דוח שנתי מפורט לעמיתים',
    what: 'נשלח או זמין מהקופה פעם בשנה. כולל הפקדות לפי חודש משכורת, יתרה, דמי ניהול ותשואה.',
    steps: [
      'היכנסו לאזור האישי באתר או באפליקציה של הקופה או חברת הביטוח.',
      'חפשו «דוחות» או «דוח שנתי» ובחרו «דוח שנתי מפורט לעמיתים».',
      'בחרו את השנה הזו והורידו את הדוח כ-PDF.',
      'ודאו שיש בו טבלת הפקדות עם חודש משכורת לכל שורה.'
    ],
    note: 'יש כמה קופות? מעלים דוח נפרד לכל קופה. שמות התפריטים משתנים בין הקופות.'
  },
  {
    key: 'deposits',
    title: 'דוח הפקדות מהקופה (דרך הר הכסף)',
    what: 'הר הכסף מראה אילו קופות יש לכם. את דוח ההפקדות עצמו מזמינים מכל קופה.',
    steps: [
      'בהר הכסף (איתור חסכונות) מקבלים רשימה של גופים עם פרטי קשר, בלי סכומים. את הרשימה הזו לא מעלים.',
      'ברשימה, חפשו גופים בסוג מוצר «פעילה». אלה הקופות שמופקד אליהן כסף.',
      'אצל כל גוף כזה היכנסו לאזור האישי, או פנו אליו בדוא"ל או בטלפון מהטבלה, ובקשו דוח הפקדות לתקופת העבודה.',
      'ביטוח מנהלים? בהר הביטוח רואים רק את הפוליסה והחברה. את דוח ההפקדות מזמינים מחברת הביטוח.',
      'הורידו את הדוח כ-PDF והעלו אותו כאן. כמה קופות פעילות? דוח נפרד לכל אחת.'
    ],
    note: 'אפשר להזמין דוח הפקדות בכל חלק של השנה, גם לפני שהשנה הסתיימה. הפקדות של החודשיים האחרונים יכולות עוד לא להופיע בו, כי הן נקלטות באיחור, וזה תקין. מסך התוצאות של הר הכסף ומסך הפוליסות של הר הביטוח אינם דוח הפקדות. דוח שמציג יתרות בלבד גם לא מספיק, כי צריך בו סכום לכל חודש.'
  },
  {
    key: 'managers',
    title: 'דוח ביטוח מנהלים',
    what: 'דוח מחברת הביטוח על הפוליסה: הפקדות לפי חודש, יתרה ודמי ניהול.',
    steps: [
      'בתלוש מופיעה הפרשה לביטוח מנהלים (למשל «מגדל ביט»). זו הפוליסה שהדוח שלה נדרש.',
      'היכנסו לאזור האישי בחברת הביטוח, או פנו אליה, ובקשו דוח שנתי או דוח הפקדות לפוליסה.',
      'ודאו שיש בו סכום לכל חודש.',
      'הורידו את הדוח כ-PDF והעלו אותו כאן.'
    ],
    note: 'ביטוח מנהלים ופנסיה באותה חברה (למשל מגדל) הם שני דוחות נפרדים. הר הביטוח רק מראה שהפוליסה קיימת, ולא את ההפקדות.'
  },
  {
    key: 'study',
    title: 'דוח קרן השתלמות',
    what: 'דוח מקרן ההשתלמות: הפקדות לפי חודש, של העובד ושל המעסיק, ויתרה.',
    steps: [
      'בתלוש מופיעה הפרשה לקרן השתלמות (למשל «מור קה"ש»).',
      'היכנסו לאזור האישי בקרן ההשתלמות, או פנו אליה, ובקשו דוח שנתי או דוח הפקדות.',
      'ודאו שיש בו סכום לכל חודש, גם של העובד וגם של המעסיק.',
      'הורידו את הדוח כ-PDF והעלו אותו כאן.'
    ],
    note: 'קרן השתלמות אינה חלק מהפנסיה, והדוח שלה נפרד.'
  }
] as const;

/** A file the upload area can accept: a PDF or an image, by MIME type or by extension when the type is missing. */
export function uploadAccepted(file: { name: string; type: string }): boolean {
  const mimeOk = !file.type || ALLOWED_MIME.test(file.type);
  const extOk = ALLOWED_EXT.test(file.name);
  return mimeOk || extOk;
}

/** The message shown when one chosen file cannot be uploaded, or null when it can. */
export function uploadRejection(file: { name: string; type: string }): string | null {
  return uploadAccepted(file) ? null : `לא ניתן להעלות: ${file.name}. רק PDF או תמונה.`;
}

/** Split a drop or a file picker into files to keep and names to reject. */
export function partitionUploads<T extends { name: string; type: string }>(files: readonly T[]): { ok: T[]; rejected: string[] } {
  const ok: T[] = [];
  const rejected: string[] = [];
  for (const file of files) {
    if (uploadAccepted(file)) ok.push(file);
    else rejected.push(file.name);
  }
  return { ok, rejected };
}

/** The message under the upload area when some of the chosen files were rejected. Empty when every file was kept. */
export function rejectedUploadMessage(names: readonly string[]): string {
  return names.length ? `לא ניתן להעלות: ${names.join(', ')}. רק PDF או תמונה.` : '';
}
