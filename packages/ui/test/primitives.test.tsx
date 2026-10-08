import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  Badge,
  Banner,
  Breadcrumbs,
  Button,
  Card,
  Checkbox,
  ChoiceGroup,
  EmptyState,
  EnvironmentBanner,
  ErrorState,
  Field,
  Input,
  Link,
  Pagination,
  Radio,
  Select,
  Skeleton,
  StatusChip,
  Stepper,
  Table,
  TabNav,
  Td,
  Textarea,
  Th,
  environmentBannerText,
  paginationRange,
} from '../src';
import { sampleSteps } from '../src/gallery/samples';
import { expectNoAxeViolations } from './axe';

describe('Button and Link', () => {
  it('defaults to type=button and renders a link when given href', async () => {
    const { container } = render(
      <div>
        <Button>Save</Button>
        <Button type="submit" variant="secondary">
          Send
        </Button>
        <Button href="/apply" iconEnd="arrow-right">
          Apply
        </Button>
        <Button variant="danger" disabled>
          Remove
        </Button>
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('button');
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('type')).toBe('submit');
    expect(screen.getByRole('link', { name: 'Apply' }).getAttribute('href')).toBe('/apply');
    expect(screen.getByRole('button', { name: 'Remove' }).className).toContain('pa-button--danger');
    await expectNoAxeViolations(container);
  });

  it('announces new-tab links and sets rel', async () => {
    const { container } = render(
      <p>
        <Link href="https://example.com" target="_blank">
          Example
        </Link>{' '}
        <Link href="/x" arrow>
          More
        </Link>
      </p>,
    );
    const a = screen.getByRole('link', { name: /Example/ });
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a.textContent).toContain('(opens in a new tab)');
    await expectNoAxeViolations(container);
  });
});

describe('Form fields', () => {
  it('wires label, hint and error to the control', async () => {
    const { container } = render(
      <form>
        <Field label="Email" hint="Work address" error="Enter a valid email." required>
          <Input name="email" />
        </Field>
        <Field label="Field" showOptional>
          <Select name="f" placeholder="Choose" options={[{ value: 'a', label: 'A' }]} />
        </Field>
        <Field label="Notes">
          <Textarea name="n" />
        </Field>
      </form>,
    );
    const input = screen.getByRole('textbox', { name: /Email/ });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.hasAttribute('required')).toBe(true);
    const describedBy = input.getAttribute('aria-describedby')!.split(' ');
    expect(describedBy.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'Work address',
      'Error: Enter a valid email.',
    ]);
    expect(screen.getByRole('combobox', { name: /Field/ })).toBeTruthy();
    expect(screen.getByText('Optional')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Notes' }).tagName).toBe('TEXTAREA');
    await expectNoAxeViolations(container);
  });

  it('groups radios and checkboxes in a fieldset with legend and error', async () => {
    const { container } = render(
      <ChoiceGroup legend="What is wrong?" error="Choose one." required>
        <Radio name="w" value="a" label="Time" hint="Logged time" />
        <Radio name="w" value="b" label="Rate" />
        <Checkbox name="c" value="c" label="Also email me" />
      </ChoiceGroup>,
    );
    const group = screen.getByRole('group', { name: /What is wrong\?/ });
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'Time' }).getAttribute('aria-describedby'),
    ).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Also email me' })).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});

describe('Surfaces', () => {
  it('Card, Badge and StatusChip carry text, not colour alone', async () => {
    const { container } = render(
      <div>
        <Card
          title="Pay"
          eyebrow="Sample"
          actions={<Button size="sm">Open</Button>}
          footer={<Link href="#">More</Link>}
        >
          <p>Body</p>
        </Card>
        <Badge>Brief</Badge>
        <Badge variant="seal" icon="seal">
          Verified
        </Badge>
        <StatusChip tone="restricted">Payment failed</StatusChip>
      </div>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Pay' })).toBeTruthy();
    const chip = screen.getByText('Payment failed').parentElement!;
    expect(chip.querySelector('svg')).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('Table has a caption, scoped headers and a focusable scroll region', async () => {
    const { container } = render(
      <Table caption="Lines" captionHidden>
        <thead>
          <tr>
            <Th>Item</Th>
            <Th numeric>Amount</Th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <Td>Row</Td>
            <Td numeric>1</Td>
          </tr>
        </tbody>
      </Table>,
    );
    expect(screen.getByRole('table', { name: 'Lines' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Lines' }).getAttribute('tabindex')).toBe('0');
    expect(screen.getAllByRole('columnheader')[0]!.getAttribute('scope')).toBe('col');
    await expectNoAxeViolations(container);
  });
});

describe('Banners', () => {
  it('static banners are not live regions; reactive ones are', async () => {
    const { container } = render(
      <div>
        <Banner title="Static">Body</Banner>
        <Banner tone="notice" live="polite" title="You’re offline" />
        <Banner tone="restricted" live="assertive" title="Payment failed" />
      </div>,
    );
    expect(screen.getAllByRole('status').length).toBe(1);
    expect(screen.getAllByRole('alert').length).toBe(1);
    await expectNoAxeViolations(container);
  });

  it('environment banner text per 33 §4.1; production renders nothing', () => {
    expect(environmentBannerText('local')).toBe('Local environment · synthetic data');
    expect(environmentBannerText('preview', 12)).toBe('Preview of PR #12 · synthetic data');
    expect(environmentBannerText('staging')).toBe('Staging · synthetic data');
    expect(environmentBannerText('production')).toBeNull();
    const { container } = render(<EnvironmentBanner environment="production" />);
    expect(container.innerHTML).toBe('');
    render(<EnvironmentBanner environment="local" />);
    expect(screen.getByText('Local environment · synthetic data')).toBeTruthy();
  });
});

describe('States', () => {
  it('skeleton is hidden from assistive tech except its label', async () => {
    const { container } = render(<Skeleton label="Loading your applications" />);
    expect(container.querySelector('.pa-skeleton')!.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('Loading your applications')).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('empty and error states answer what, when/safe, what next, who, with two exits', async () => {
    const { container } = render(
      <div>
        <EmptyState
          title="No briefs this week"
          next="Expected next: week of 19 Oct."
          action={<Button>Get notified</Button>}
        />
        <ErrorState
          headingLevel={2}
          title="We couldn’t load this"
          safety="Your work is saved."
          nextSteps="Try again."
          contact="Contact a person."
          reference="ERR-TEST"
          primaryAction={<Button>Try again</Button>}
          secondaryAction={<Link href="/">Home</Link>}
        />
      </div>,
    );
    expect(screen.getByRole('heading', { name: 'No briefs this week' })).toBeTruthy();
    expect(screen.getByText('ERR-TEST').tagName).toBe('CODE');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});

describe('Navigation', () => {
  it('pagination range keeps first, last and neighbours', () => {
    expect(paginationRange(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationRange(4, 12)).toEqual([1, 2, 3, 4, 5, null, 12]);
    expect(paginationRange(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(paginationRange(20, 20)).toEqual([1, null, 19, 20]);
  });

  it('pagination, breadcrumbs and tab nav mark the current item', async () => {
    const { container } = render(
      <div>
        <Breadcrumbs items={[{ label: 'Pay', href: '/pay' }, { label: 'Statement' }]} />
        <TabNav
          label="Sections"
          items={[
            { href: '/a', label: 'A', current: true },
            { href: '/b', label: 'B', count: 2 },
          ]}
        />
        <Pagination page={2} pageCount={3} hrefTemplate="/list?page={page}" />
      </div>,
    );
    expect(screen.getByText('Statement').getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'A' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Page 2' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: /Next/ }).getAttribute('href')).toBe('/list?page=3');
    expect(screen.getByRole('link', { name: /Previous/ }).getAttribute('href')).toBe(
      '/list?page=1',
    );
    await expectNoAxeViolations(container);
  });

  it('renders nothing for a single page', () => {
    const { container } = render(<Pagination page={1} pageCount={1} hrefTemplate="?p={page}" />);
    expect(container.innerHTML).toBe('');
  });

  it('stepper shows status in words, requirement, effort and pay on every row', async () => {
    const { container } = render(
      <Stepper
        title="Application"
        summary="1 of 5 steps · about 30 min left"
        steps={sampleSteps}
      />,
    );
    const rows = container.querySelectorAll('.pa-stepper__step');
    expect(rows.length).toBe(5);
    for (const row of rows) {
      expect(row.querySelector('.pa-stepper__status')!.textContent).toMatch(
        /Done|In progress|Not started|Locked|Needs attention/,
      );
      expect(row.textContent).toMatch(/Required|Optional/);
      expect(row.textContent).toMatch(/Paid|Unpaid/);
    }
    expect(container.querySelector('[aria-current="step"]')!.textContent).toBe(
      'Add your credentials',
    );
    // Locked steps are not links.
    expect(screen.queryByRole('link', { name: 'Book a screening conversation' })).toBeNull();
    await expectNoAxeViolations(container);
  });
});
