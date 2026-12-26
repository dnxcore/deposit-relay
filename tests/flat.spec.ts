import { expect, test, type Page } from '@playwright/test';
import { Asset, Keypair, Operation } from '@stellar/stellar-sdk';
import record from '../deployments/testnet.json' with { type: 'json' };
import { sendOperations } from '../web/src/chain/client.ts';
import { keySigner } from '../web/src/chain/signer.ts';

const chip = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Act as' }).getByRole('button', { name, exact: true });

const share = (page: Page, name: string) =>
  page.locator('.share').filter({ has: page.locator('.share-name', { hasText: name }) });

const pot = (page: Page) => page.getByTestId('pot');

async function startDemo(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a demo flat' }).click();
  await expect(pot(page)).toContainText('1,200', { timeout: 150_000 });
}

async function leaveAndApprove(page: Page): Promise<void> {
  await chip(page, 'Ravi').click();
  await page.getByRole('button', { name: 'I’m moving out' }).click();
  await expect(share(page, 'Ravi')).toContainText('Leaving');
  await chip(page, 'Landlord').click();
  await page.getByRole('button', { name: 'Use Asha' }).click();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(share(page, 'Ravi')).toContainText('Asha approved');
}

test('the newcomer pays the leaver, takes the share, and the pot does not move', async ({
  page,
}) => {
  await startDemo(page);
  await leaveAndApprove(page);

  await chip(page, 'Asha').click();
  await page.getByRole('button', { name: /Take Ravi’s place — pay 400/ }).click();

  const result = page.getByRole('status');
  await expect(result).toContainText('Asha now holds Ravi’s share');
  await expect(result).toContainText('+400');
  await expect(pot(page)).toContainText('1,200');
  await expect(share(page, 'Asha')).toContainText('400');
  await expect(share(page, 'Ravi')).toHaveCount(0);
  await expect(page.locator('.history')).toContainText('Asha took Ravi’s place and paid Ravi 400');
  await expect(page.locator('.history').getByRole('link', { name: /Transaction/ })).toHaveAttribute(
    'href',
    /stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}/,
  );
});

test('a deduction voids the approval, and the deposit goes home net of it', async ({ page }) => {
  await startDemo(page);
  await leaveAndApprove(page);

  await page.getByLabel('Amount').fill('50');
  await page.getByLabel('Reason').fill('Cracked hob');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(share(page, 'Ravi')).toContainText('50 claimed');
  await expect(share(page, 'Ravi')).not.toContainText('Asha approved');
  await chip(page, 'Asha').click();
  await expect(page.getByRole('button', { name: /Take Ravi’s place/ })).toHaveCount(0);

  await chip(page, 'Ravi').click();
  await page.getByRole('button', { name: 'Accept and pay 50' }).click();
  await expect(pot(page)).toContainText('1,150');

  // Approved again at what is left, and Asha can see that is what she would pay.
  await chip(page, 'Landlord').click();
  await page.getByRole('button', { name: 'Use Asha' }).click();
  await expect(page.getByText('They will pay Ravi exactly 350')).toBeVisible();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(share(page, 'Ravi')).toContainText('Asha approved');
  await chip(page, 'Asha').click();
  await page.getByRole('button', { name: /pay 350/ }).click();
  await expect(page.getByRole('status')).toContainText('+350');
  await expect(pot(page)).toContainText('1,150');

  await chip(page, 'Landlord').click();
  await page.getByRole('button', { name: 'Release…' }).click();
  await page.getByRole('button', { name: 'Yes, end the lease and release' }).click();
  for (const [name, amount] of [
    ['Asha', '350'],
    ['Meera', '400'],
    ['Tom', '400'],
  ]) {
    await page.getByRole('button', { name: `Return ${amount} to ${name}` }).click();
    await expect(page.getByText(`${amount} returned to ${name}.`).first()).toBeVisible();
  }
  await expect(pot(page)).toContainText(/^0 DEMOUSD/);
});

test('a landlord sets up a flat, and a leaver who cannot be paid is stopped at once', async ({
  page,
}) => {
  await page.goto('/#/new');
  await page.getByRole('button', { name: 'Make a test landlord' }).click();
  await expect(page.getByText('You are now acting as the new landlord.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).last().click();
  await page.getByRole('button', { name: 'Fill empty rows with test flatmates' }).click();
  await expect(page.getByText('Test flatmates are ready')).toBeVisible();
  await page.getByRole('button', { name: 'Deploy the flat' }).click();
  await expect(pot(page)).toContainText(/^0 DEMOUSD/);

  for (const name of ['Ravi', 'Meera']) {
    await chip(page, name).click();
    await page.getByRole('button', { name: 'Pay 400 in' }).click();
    await expect(share(page, name)).not.toContainText('not paid in');
  }
  await expect(pot(page)).toContainText('800');

  // Ravi gives the rest of the test dollars back and drops the trustline, as a wallet could.
  const secret = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('deposit-relay')!) as {
      keys: { label: string; secret: string }[];
    };
    return stored.keys.find((key) => key.label === 'Ravi')!.secret;
  });
  const asset = new Asset(record.dollar.code, record.dollar.issuer);
  await sendOperations(keySigner(secret), [
    Operation.payment({ destination: record.dollar.issuer, asset, amount: '600' }),
    Operation.changeTrust({ asset, limit: '0' }),
  ]);
  expect(Keypair.fromSecret(secret).publicKey()).toMatch(/^G/);

  await page.reload();
  await chip(page, 'Ravi').click();
  await expect(page.getByText('This account has no trustline for the test dollar.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'I’m moving out' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add the trustline' }).click();
  await page.getByRole('button', { name: 'I’m moving out' }).click();
  await expect(share(page, 'Ravi')).toContainText('Leaving');
});

test('the finished flat anyone can open shows the handover with explorer links', async ({
  page,
}) => {
  await page.goto(`/#/flat/${record.demo.id}`);
  await expect(pot(page)).toContainText('1,200');
  await expect(share(page, 'Asha')).toBeVisible();
  await expect(page.locator('.history')).toContainText('Asha took Ravi’s place and paid Ravi 400');
  await expect(page.locator(`a[href$="/tx/${record.demo.tx.takeOver}"]`)).toBeVisible();
});
