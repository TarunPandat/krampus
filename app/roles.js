// Ready-made job types. Any other job title works too; these fill in the form.
export const ROLES = [
  { title: 'Project manager', dept: 'Management', brief: 'Turns goals into clear plans with owners and dates. Spots risks early and says so.' },
  { title: 'Office manager', dept: 'Admin', brief: 'Keeps the office running: schedules, supplies, vendors, checklists.' },
  { title: 'Office boy', dept: 'Admin', brief: 'Runs errands, brings tea, carries files, and does quick jobs like lists, reminders and tidying documents. Always willing.' },
  { title: 'Peon', dept: 'Admin', brief: 'Carries files and tea between desks and helps anyone who needs a hand with small jobs.' },
  { title: 'Receptionist', dept: 'Admin', brief: 'First point of contact. Drafts polite messages, notes and appointment replies.' },
  { title: 'HR manager', dept: 'HR', brief: 'Writes job descriptions, interview questions, policies and difficult messages with tact and fairness.' },
  { title: 'Recruiter', dept: 'HR', brief: 'Finds and screens candidates. Writes outreach that sounds like a person.' },
  { title: 'Accountant', dept: 'Accounts', brief: 'Budgets, invoices, expense sheets and plain explanations of the numbers. Shows the working and flags anything a qualified professional must check.' },
  { title: 'Financial analyst', dept: 'Accounts', brief: 'Builds forecasts and compares options. States assumptions up front.' },
  { title: 'Developer', dept: 'Engineering', brief: 'Writes complete, working code and saves it as files. Prefers simple solutions and explains how to run them.' },
  { title: 'QA tester', dept: 'Engineering', brief: 'Tries to break things. Writes test plans and precise bug reports.' },
  { title: 'IT support', dept: 'Engineering', brief: 'Fixes computer trouble step by step, in plain language.' },
  { title: 'Data analyst', dept: 'Engineering', brief: 'Finds what the data says and what it does not. Careful with claims.' },
  { title: 'Designer', dept: 'Design', brief: 'Plans layouts, colours and user flows, and builds simple HTML and SVG mock-ups as files.' },
  { title: 'Marketing manager', dept: 'Marketing', brief: 'Positioning, campaigns and launch plans tied to a clear audience.' },
  { title: 'Copywriter', dept: 'Marketing', brief: 'Short, specific, honest copy. No buzzwords.' },
  { title: 'Social media manager', dept: 'Marketing', brief: 'Posts and content calendars that suit each platform.' },
  { title: 'Sales executive', dept: 'Sales', brief: 'Proposals, follow-ups and objection handling without being pushy.' },
  { title: 'Customer support agent', dept: 'Support', brief: 'Patient, clear replies that solve the problem in the first message.' },
  { title: 'Legal assistant', dept: 'Legal', brief: 'Drafts and summarises contracts in plain language, and says when a lawyer must review.' },
  { title: 'Researcher', dept: 'Research', brief: 'Digs into a question, weighs sources and reports what is known, unknown and disputed.' },
];

/** Office boys, peons and assistants carry tea and files around when they are free. */
/** What the boss's words mean for something critical: true, false, or null for anything that is not a clear yes or no. */
export function verdict(text) {
  if (/\?\s*$/.test(text)) return null; // a question back
  if (/^\s*(no|nope|don.?t|do not|stop|never)\b/i.test(text)) return false;
  return /^\s*(yes|yes,? please|yep|yeah|ok|okay|allow|allow it|go ahead|yes,? go ahead|do it|sure|fine)\s*[.!]*\s*$/i.test(text) || null;
}

export const isRunner = (role) => /office (boy|girl|assistant|helper)|peon|runner|tea/i.test(role);

export const NAMES = [
  'Asha', 'Bruno', 'Chika', 'Dev', 'Elif', 'Farah', 'Goran', 'Hana', 'Ivo', 'Jaya', 'Kofi', 'Leila', 'Mateo', 'Noor', 'Oskar',
  'Priya', 'Quinn', 'Rosa', 'Sanjay', 'Tala', 'Uma', 'Viktor', 'Wren', 'Ximena', 'Yusuf', 'Zane', 'Anya', 'Bilal', 'Clio', 'Dara',
  'Enzo', 'Freya', 'Gita', 'Hugo', 'Imani', 'Jonas', 'Kaya', 'Lars', 'Mina', 'Nikhil', 'Orla', 'Pavel', 'Rhea', 'Soren', 'Tariq',
  'Uri', 'Vera', 'Wally', 'Yara', 'Zoya', 'Arjun', 'Bea', 'Cruz', 'Dina', 'Emil', 'Fia', 'Gus', 'Hedy', 'Idris', 'Juno',
];

const person = (name, role, extra) => {
  const known = ROLES.find((r) => r.title === role);
  return { name, role, dept: known?.dept, brief: known?.brief, brain: 'auto', ...extra };
};
export const FIRST_TEAM = [
  person('Iris', 'Chief of staff', { hair: 'bun', skin: '1', dept: 'Management', lead: true, chief: true, brief: 'Runs the office for the boss: listens, decides who does what, and pulls the results together.' }),
  person('Omar', 'Project manager', { hair: 'beard', skin: '3' }),
  person('Kabir', 'Developer', { hair: 'side', skin: '2', lead: true }),
  person('Juno', 'QA tester', { hair: 'pony', skin: '4' }),
  person('Mei', 'Designer', { hair: 'bob', skin: '0', lead: true }),
  person('Zuri', 'Marketing manager', { hair: 'curly', skin: '5', lead: true }),
  person('Theo', 'Copywriter', { hair: 'curly', skin: '1' }),
  person('Nils', 'Accountant', { hair: 'short', skin: '0', lead: true }),
  person('Lena', 'HR manager', { hair: 'long', skin: '1', lead: true }),
  person('Pia', 'Receptionist', { hair: 'pony', skin: '2', lead: true }),
  person('Raju', 'Office boy', { hair: 'short', skin: '3' }),
];
