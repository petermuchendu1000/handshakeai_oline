# How the market publishes eligibility

Scraped 18 Oct 2026 from the live policy pages. M-13 ("Can I work from...?") has to answer three
questions: where you may work from, what immigration status you need, and what we check about you.
All four competitors answer at least one of them in public, and between them they answer all three.

| Source | Page | What it publishes |
| ------ | ---- | ----------------- |
| Outlier | `outlier.ai/legal/flexible-working-guidelines`, effective 15 Jul 2026 | A flat allow-list of 124 countries, plus relocation, travel and VPN rules |
| Mercor | `talent.docs.mercor.com/policies/supported-countries` | Supported and unsupported lists, and a closed-world rule |
| Mercor | `talent.docs.mercor.com/policies/background-check` | What is checked, what disqualifies, who runs it, how to dispute |
| Handshake AI | `support.joinhandshake.com/.../Fellowship-Work-Authorization-Eligibility` | Named visa statuses, supported and not, with the reason |
| Alignerr | `alignerr.com/en/faqs` | Asks visa, sponsorship and student questions; publishes no list |

## 1. Where you may work from

**Mercor publishes two lists and a closed-world rule.** Supported countries are grouped by
continent and tagged with the payout provider ("Payouts use Stripe Connect. Countries marked Wise
are paid through Wise instead."). Then, verbatim:

> Mercor cannot onboard experts or issue contracts in any of these locations, **or in any location
> that does not appear on this page**. If yours is one of them, please do not begin work.

That last clause is the whole design. Silence means no. Their unsupported list runs to about 185
entries and includes China, Hong Kong, Iran, Cuba, Belarus, Crimea and Donetsk alongside dozens of
small territories where a payout rail simply does not reach.

**Outlier publishes one list of 124 countries** and three operating rules worth taking as written:

- Your Primary Location is set at onboarding from a government ID, and it decides your tax forms.
- Relocation, including between US states, means updating your profile and possibly a new ID.
- Travel: "Outlier might not be available in the country to which you are travelling, and the use
  of VPNs to mask your presence in a restricted country is not permitted."

It also says customers may narrow a project further, to specific states, regions or countries. So
country eligibility is the floor, not the answer for any given brief.

## 2. What immigration status you need

**Handshake AI is the only one that names statuses, and it is the best page of the four.** US
persons need an SSN or ITIN before onboarding can finish. International participation is
invite-only.

Supported: US citizens and lawful permanent residents; F-1 on CPT or OPT; H-4 with an EAD; L-2;
DACA; refugee; asylum seeker or grantee; Temporary Protected Status.

Not supported: F-1 STEM OPT extension; J-1; H-1B; TN; H-4 without an EAD. And the reason, which is
the part worth copying:

> Most of these require an employer-employee relationship. Handshake AI operates under a contractor
> model and not an employer-employee relationship.

They also carry the practical detail a student actually needs: CPT or OPT needs Designated School
Official approval, they will provide an offer letter as the basis for it but only once a project
invitation exists, their work may not satisfy a school that requires a CPT course, and minimum and
maximum hour rules under those programmes are the student's responsibility.

## 3. What is checked about you

**Mercor publishes its background-check policy in full.** ID verification is a separate step.
Criminal and regulatory checks may include criminal records (local, national and international),
sanctions and regulatory lists for finance and legal work (OFAC, SEC, FCA) with professional
disciplinary databases, civil litigation for patterns of fraud or malpractice, and global
watchlists.

Disqualifying offences are named: fraud, embezzlement, insider trading, violent crime, professional
misconduct. And then the counterweight: "Local regulations may require individual assessment,
including consideration of rehabilitation, time elapsed since the offence, or evidence of good
character."

The operational detail they publish and nobody else does: providers are Certn and Zinc, most Certn
checks take 5 to 7 business days, discrepancies are disputed with the provider rather than with
Mercor, a failed check withdraws every related offer, and **a cleared check stays valid for five
years and is reused** rather than repeated per project.

## 4. What to take, and what we already have that they do not

Take, more or less as written:

1. **Mercor's two lists and the closed-world sentence.** It is the only honest default, and it is
   what our `not_possible` state already means.
2. **Outlier's three operating rules**: Primary Location from a government ID, relocation updates
   the profile, and no VPN to mask presence in a restricted country.
3. **Outlier's warning that a client may narrow a brief further**, so the country list is a floor.
4. **Handshake's named visa list, and above all its reason.** "Most of these require an
   employer-employee relationship, and we operate a contractor model" is true of us too, and it
   turns a refusal into an explanation.
5. **Mercor's background-check shape**, including the five-year reuse and disputing with the
   provider.

What M-13 already has that none of them does: **three states, not two**. `eligible`, `not_possible`
and, in between, `not_yet`. Mercor and Outlier publish a binary, so a country that is coming is
indistinguishable from a country that never will be. Our page can say which, and say what has to
happen first. The checker is also a GET form that works with JavaScript off, which none of their
pages manage.

The one thing to avoid: Handshake's page is US-only by default and routes everyone else to an
invite. That is a reasonable answer for a US student network and the wrong one for a panel of
practitioners whose whole premise is the best person in a field, wherever they practise.
