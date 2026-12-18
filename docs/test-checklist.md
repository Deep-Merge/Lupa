# Lupa 4.0: acceptance checklist

Androw, this is the walkthrough for testing Lupa before launch. Each line is one thing to try, with what you should see. Tick it, or write a note next to it. Anything that looks wrong or unclear is useful, however small.

The test users are listed at the end. We'll send the passwords separately.

## A. First look (as Director)

- [ ] Sign in. If two-step verification is on, you're asked for the code.
- [ ] The dashboard greets you and shows six figures: receivable, to bill, received, paid, net cash and cash margin.
- [ ] Clicking any of the six figures opens "Detalle financiero", with the formula, the records behind the figure and a link to the module.
- [ ] With "All companies" selected, the table by company shows all five companies.
- [ ] Choosing one company in the company switcher changes every figure to that company only.
- [ ] Changing the currency (COP / USD) and the cut-off date changes every figure on the page.
- [ ] The cash-flow chart switches between 6 and 3 months.
- [ ] Switching the language between Spanish and English translates every label.

## B. Sales

- [ ] Create a client, then an opportunity for it, and move the opportunity through the funnel stages.
- [ ] Prepare a quote from the opportunity, send it, accept it and turn it into a contract.
- [ ] Download the quote PDF.

## C. Projects and operations

- [ ] Create a project under the contract. Add team members, deliverables and tasks.
- [ ] Log hours, then approve them.
- [ ] The project's indicators (operational, contractual, financial, budget) open with an explanation of each.
- [ ] Register a change request and a risk.
- [ ] Upload a document. A PDF is accepted; a renamed file of a different type is refused.
- [ ] In Support, create a ticket. The SLA shows as "4 h / 24 h", the target date is filled in for you, and resolving the ticket asks for the solution.
- [ ] In Licences, add a licence that ends in about 60 days. It appears under "Por vencer", and an alert appears.

## D. Money

- [ ] Plan an instalment, then issue its collection invoice (cuenta de cobro) and download the PDF.
- [ ] Record a client payment against the invoice. The receivables balance drops by that amount.
- [ ] Reverse a payment. A reason is required, and the figures go back.
- [ ] Request a payment order, then try to approve it as the same person. It is refused.
- [ ] Approve the order as another Director or Finance user, then pay it.
- [ ] In Treasury, the calendar shows money coming in and going out.
- [ ] In Costs, record an expense and a team payment.

## E. Alerts and reports

- [ ] In Notifications, the unread count in the side menu matches the "Pendientes" tab. Marking an alert as read moves it to "Leídas".
- [ ] In Settings → Global alert rules, change "Licencias" from 90 days to 30. The licence alert from section C disappears.
- [ ] In Reports, each of the five tabs matches the dashboard, and "Exportar CSV" opens in Excel.
- [ ] In Audit, you can see your own actions from today, including your sign-in.

## F. Roles and companies

Sign in as each test user and check what you see:

| User | Should see |
|---|---|
| Finance | Every finance screen. No settings and no users |
| Project lead | Only their projects. Can request orders but not approve them. No billing or payments |
| Collaborator | Only their projects and tasks, with no amounts anywhere |
| Sales | Clients, opportunities and quotes. No finance |
| Auditor | Everything, read only. Can export |
| Nexo Tecnología (Finance) | Only Nexo Tecnología's records, never the other companies' |

## Test users

| Role | Email |
|---|---|
| Director | sent separately |
| Finance | finanzas@lupa.test |
| Project lead | lider@lupa.test |
| Collaborator | equipo@lupa.test |
| Sales | comercial@lupa.test |
| Auditor | auditoria@lupa.test |
| Finance, Nexo Tecnología only | nexo@lupa.test |
