// The case-study demo script (same as the README). Each step names the person to log in as and the page to open.
// Used by the login page (pick a scenario, log in as the right person) and the home page (your steps).
export const SCENARIOS = [
  { title: 'The disputed inspection', steps: [
    { who: 'Saad Anwar', to: '/evidence/INS-1', text: 'Open the evidence for INS-1: the version in force, the exception used and the engineer\u2019s certification on that day.' },
  ] },
  { title: 'Reviewer independence', steps: [
    { who: 'Rizwan Ahmed', to: '/reviews', text: 'Open version 2: Rizwan is "not independent" because he wrote one of its sections.' },
    { who: 'Rabia Hasan', to: '/reviews', text: 'Try "Approve an old copy": it is refused. Then approve the real copy.' },
    { who: 'Laila Farooq', to: '/reviews', text: 'Give the second approval.' },
  ] },
  { title: 'Publishing', steps: [
    { who: 'Kamran Javed', to: '/publishing', text: 'Publish v2. INS-1 stays on v1, and its project is notified.' },
  ] },
  { title: 'Partner withdrawal', steps: [
    { who: 'Pasha Rahman', to: '/resources/PROC-PRV', text: 'Request withdrawal of the partner\u2019s section.' },
    { who: 'Kamran Javed', to: '/publishing', text: 'Process the request: the section is frozen but kept in old versions.' },
  ] },
  { title: 'Confidential client', steps: [
    { who: 'Parveen Akhtar', to: '/resources?q=Corvia', text: 'Search for "Corvia": nothing is found.' },
    { who: 'Pervaiz Iqbal', to: '/resources?q=Corvia', text: 'The same search finds it, because Pervaiz is on that project.' },
  ] },
  { title: 'Specialist allocation', steps: [
    { who: 'Parveen Akhtar', to: '/specialist-requests', text: 'Create a request with the default dates and open the candidates: no one is suitable on 2 Dec. Change the dates to 3\u20134 Dec and reserve Sameer.' },
    { who: 'Chandni Aziz', to: '/client', text: 'Approve Sameer. Travel and access references are issued.' },
    { who: 'Parveen Akhtar', to: '/specialist-requests', text: 'Extend the booking, replace the specialist, or suspend the assignment.' },
  ] },
  { title: 'Offline field work', steps: [
    { who: 'Ali Khan', to: '/inspections/INS-1', text: 'Download the guidance, switch on "Simulate no connectivity" in the Offline Outbox, then record observations.' },
    { who: 'Ehsan Qureshi', to: '/inspections/INS-1', text: 'Add a record to the same inspection.' },
    { who: 'Ali Khan', to: '/outbox', text: 'Go back online and send: the record is flagged as a conflict. Send again: it is a duplicate.' },
    { who: 'Parveen Akhtar', to: '/inspections/INS-1', text: 'Consolidate the records. The client\u2019s signed copy does not change.' },
  ] },
  { title: 'Record decisions', steps: [
    { who: 'Ali Khan', to: '/projects/PRJ-100', text: 'Record a decision that departs from the procedure.' },
    { who: 'Saima Rauf', to: '/projects/PRJ-100', text: 'Authorise it as a temporary exception with an expiry date.' },
  ] },
  { title: 'Emergency access', steps: [
    { who: 'Saima Rauf', to: '/emergency-access', text: 'Give Tariq 4 hours on PRJ-100.' },
    { who: 'Saad Anwar', to: '/emergency-access', text: 'Review the grant. Either of them can revoke it.' },
  ] },
  { title: 'Inspection following a variant', steps: [
    { who: 'Ehsan Qureshi', to: '/inspections', text: 'INS-2 follows the approved Portuguese translation. Once v2 is published, the translation shows "needs rework", but INS-2 keeps it.' },
    { who: 'Saad Anwar', to: '/evidence/INS-2', text: 'The evidence shows the variant, who approved it and its hash check.' },
  ] },
  { title: 'Performance dashboard', steps: [
    { who: 'Danish Malik', to: '/dashboard', text: 'Only completed quarters, counts below 3 shown as "<3", no client names.' },
  ] },
];

/** The demo steps a person takes, with the scenario each belongs to. */
export const stepsFor = (name) =>
  SCENARIOS.flatMap((s, i) => s.steps.filter((st) => st.who === name).map((st) => ({ ...st, n: i + 1, scenario: s.title })));
