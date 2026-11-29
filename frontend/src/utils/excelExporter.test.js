import * as XLSX from 'xlsx';
import { exportRegistrationsToExcel, exportAllToExcel } from './excelExporter';

// The `@/` alias is webpack-only and does not resolve under Jest, so mock the
// one function the exporter needs from it — faithfully (one {label, value}
// per extra field, value stringified), without touching the Jest config.
jest.mock('@/lib/registrationFormConfig', () => ({
  describeExtraFields: (_event, extraFields) => {
    if (!extraFields || typeof extraFields !== 'object') return [];
    return Object.keys(extraFields).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      value: String(extraFields[key] ?? ''),
    }));
  },
}), { virtual: true });

// Run the real xlsx serializer (where the 32,767-characters-per-cell check
// lives) without touching the filesystem or triggering a browser download.
jest.mock('xlsx', () => {
  const actual = jest.requireActual('xlsx');
  return {
    ...actual,
    writeFile: jest.fn((workbook) => {
      actual.write(workbook, { bookType: 'xlsx', type: 'buffer' });
    }),
  };
});

const event = { name: 'Demo Premier League' };
const categories = [{ id: 'cat1', name: 'Senior' }];

const makeReg = (overrides = {}) => ({
  name: 'Test Player',
  status: 'pending_approval',
  email: 'test@example.com',
  contact_number: '9876543210',
  age: 25,
  position: 'Batsman',
  category_id: 'cat1',
  ...overrides,
});

const firstSheetRows = () => {
  const workbook = XLSX.writeFile.mock.calls[0][0];
  const sheetName = workbook.SheetNames[0];
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
};

describe('excel export cell-length guard', () => {
  beforeEach(() => {
    XLSX.writeFile.mockClear();
  });

  test('a base64 photo does not break the export and is replaced with a placeholder', () => {
    const bigDataUri = 'data:image/jpeg;base64,' + 'A'.repeat(100000);
    const reg = makeReg({ photo_url: bigDataUri });

    expect(() =>
      exportRegistrationsToExcel([reg], [], categories, event, 'all')
    ).not.toThrow();

    const rows = firstSheetRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]['Photo URL']).toBe('Photo attached (data URI, not exported)');
    expect(JSON.stringify(rows)).not.toContain('data:image/jpeg;base64');
  });

  test('a base64 ID proof is replaced with its own placeholder', () => {
    const bigDataUri = 'data:application/pdf;base64,' + 'B'.repeat(100000);
    const reg = makeReg({ identity_proof_url: bigDataUri });

    expect(() =>
      exportRegistrationsToExcel([reg], [], categories, event, 'all')
    ).not.toThrow();

    expect(firstSheetRows()[0]['ID Proof URL']).toBe(
      'ID proof attached (data URI, not exported)'
    );
  });

  test('a cell value over 32,767 characters is capped and the export succeeds', () => {
    const longText = 'x'.repeat(40000);
    const reg = makeReg({
      specialty: longText,
      extra_fields: { notes: 'y'.repeat(40000) },
    });

    expect(() =>
      exportRegistrationsToExcel([reg], [], categories, event, 'all')
    ).not.toThrow();

    const row = firstSheetRows()[0];
    const stringValues = Object.values(row).filter((v) => typeof v === 'string');
    expect(stringValues.length).toBeGreaterThan(0);
    stringValues.forEach((v) => expect(v.length).toBeLessThanOrEqual(32767));
    expect(row['Specialty']).toHaveLength(32767);
    expect(row['Specialty'].endsWith('… (truncated)')).toBe(true);
    // The long custom field is capped, not dropped.
    const notesValue = Object.entries(row).find(([k]) =>
      k.toLowerCase().includes('notes')
    )?.[1];
    expect(notesValue).toHaveLength(32767);
  });

  test('exportAllToExcel with a base64 photo exports without throwing', () => {
    const bigDataUri = 'data:image/jpeg;base64,' + 'A'.repeat(100000);
    const reg = makeReg({ photo_url: bigDataUri });

    expect(() =>
      exportAllToExcel([reg], [], categories, event)
    ).not.toThrow();

    const rows = firstSheetRows();
    expect(rows[0]['Photo URL']).toBe('Photo attached (data URI, not exported)');
  });

  test('exportAllToExcel with no data throws "No data to export"', () => {
    expect(() => exportAllToExcel([], [], categories, event)).toThrow(
      'No data to export'
    );
  });

  test('a registration_category name is exported even without category_id', () => {
    // The server records the resolved category name in registration_category
    // (member pricing) — the same value the cards show. The exporter used
    // to read only category_name / category_id, so the Category column
    // came out empty for these registrations.
    const reg = makeReg({
      category_id: undefined,
      registration_category: 'New KGRA Member',
    });

    expect(() =>
      exportRegistrationsToExcel([reg], [], categories, event, 'all')
    ).not.toThrow();

    expect(firstSheetRows()[0]['Category']).toBe('New KGRA Member');
  });

  test('a registration_category holding an id resolves to the category name', () => {
    const reg = makeReg({
      category_id: undefined,
      registration_category: 'cat1',
    });

    expect(() =>
      exportRegistrationsToExcel([reg], [], categories, event, 'all')
    ).not.toThrow();

    expect(firstSheetRows()[0]['Category']).toBe('Senior');
  });
});

describe('Amount Paid column (issue #81)', () => {
  beforeEach(() => {
    XLSX.writeFile.mockClear();
  });

  test('a registration with amount_paid: 2500 shows 2500 as a number', () => {
    const reg = makeReg({ amount_paid: 2500 });

    exportRegistrationsToExcel([reg], [], categories, event, 'all');

    const value = firstSheetRows()[0]['Amount Paid'];
    expect(value).toBe(2500);
    expect(typeof value).toBe('number');
  });

  test('a free registration with amount_paid: 0 shows 0, not blank', () => {
    const reg = makeReg({ amount_paid: 0 });

    exportRegistrationsToExcel([reg], [], categories, event, 'all');

    expect(firstSheetRows()[0]['Amount Paid']).toBe(0);
  });

  test('a registration without amount_paid shows blank', () => {
    const reg = makeReg();
    delete reg.amount_paid;

    exportRegistrationsToExcel([reg], [], categories, event, 'all');

    // A blank cell reads back as '' or is absent from the row object —
    // either way the column shows nothing for this row.
    expect(firstSheetRows()[0]['Amount Paid'] ?? '').toBe('');
  });

  test('exportAllToExcel also carries the Amount Paid column', () => {
    const reg = makeReg({ amount_paid: 2500 });

    exportAllToExcel([reg], [], categories, event);

    expect(firstSheetRows()[0]['Amount Paid']).toBe(2500);
  });

  test('a player serial_number is exported zero-padded (issue #91)', () => {
    const player = {
      id: 'p1',
      name: 'Arjun',
      status: 'available',
      category_id: 'cat1',
      base_price: 10000,
      serial_number: 27,
    };

    exportRegistrationsToExcel([], [player], categories, event, 'players');

    expect(firstSheetRows()[0]['Serial Number']).toBe('027');
  });

  test('an approved registration exports its player serial (issue #91)', () => {
    const reg = makeReg({ status: 'approved', player_id: 'p1' });
    const player = {
      id: 'p1',
      name: 'Arjun',
      status: 'available',
      category_id: 'cat1',
      serial_number: 3,
    };

    exportRegistrationsToExcel([reg], [player], categories, event, 'approved');

    expect(firstSheetRows()[0]['Serial Number']).toBe('003');
  });

  test('a player without a serial exports a blank Serial Number', () => {
    const player = {
      id: 'p1',
      name: 'Arjun',
      status: 'available',
      category_id: 'cat1',
      base_price: 10000,
    };

    exportRegistrationsToExcel([], [player], categories, event, 'players');

    expect(firstSheetRows()[0]['Serial Number'] ?? '').toBe('');
  });
});

