import * as FileSystem from 'expo-file-system/legacy';
import type { CheckoutMethod } from '@/src/services/PaymentService';

/** One line of a sale — a denormalized snapshot (names/prices as they were at sale time). */
export interface TransactionLine {
	/** The catalogue id the server prices (the variant's, when one was chosen); null on old records. */
	productId: string | null;
	productName: string;
	/** Variant name, or null for a product sold without a variant. */
	variantName: string | null;
	quantity: number;
	/** Unit price in cents — the server's when it priced the order, else the catalogue's. */
	unitCents: number;
}

/**
 * - `approved`: paid and on record server-side.
 * - `declined`: the card attempt did not complete (refused or cancelled). Kept so a
 *   receipt can still be offered for it (Apple Tap to Pay req 5.10).
 * - `unconfirmed`: the card was charged but the server's confirm failed; reconcile settles it.
 * - `refunded`: a cash sale cancelled afterwards.
 * - `pending`: a card order the server holds open with no outcome this device knows of
 *   (another device, or an app killed mid-payment). Not counted as takings.
 */
export type TransactionStatus =
	'approved' | 'declined' | 'unconfirmed' | 'refunded' | 'pending';

/** A sale as the history and receipt screens show it. */
export interface Transaction {
	/** The AEE order id. */
	id: string;
	/** Epoch milliseconds the sale was recorded. */
	timestamp: number;
	/** The server's total, in cents. */
	amountCents: number;
	method: CheckoutMethod;
	status: TransactionStatus;
	lines: TransactionLine[];
	/** The association it was sold for; null on records older than this field. */
	tenantId: string | null;
	/** SumUp's transaction code for a card sale, when the SDK returned one. */
	sumupTransactionId: string | null;
}

export type NewTransaction = Omit<Transaction, 'timestamp'>;

/** On disk: the records plus whose they are, so only a *different* seller's sign-in wipes them. */
interface StoreFile {
	version: 2;
	ownerId: string | null;
	records: Transaction[];
}

const FILE_URI = `${FileSystem.documentDirectory}transactions.json`;

const STATUSES: TransactionStatus[] = [
	'approved',
	'declined',
	'unconfirmed',
	'refunded',
	'pending',
];

function normalizeLine(raw: Partial<TransactionLine>): TransactionLine {
	return {
		productId: raw.productId ?? null,
		productName: raw.productName ?? 'Article',
		variantName: raw.variantName ?? null,
		quantity: raw.quantity ?? 1,
		unitCents: raw.unitCents ?? 0,
	};
}

/** Older records predate most fields: missing status means a sale that went through. */
function normalize(raw: Partial<Transaction>): Transaction {
	return {
		id: String(raw.id),
		timestamp: raw.timestamp ?? 0,
		amountCents: raw.amountCents ?? 0,
		method: raw.method ?? 'cash',
		status:
			raw.status && STATUSES.includes(raw.status)
				? raw.status
				: 'approved',
		lines: Array.isArray(raw.lines) ? raw.lines.map(normalizeLine) : [],
		tenantId: raw.tenantId ?? null,
		sumupTransactionId: raw.sumupTransactionId ?? null,
	};
}

async function readFile(): Promise<StoreFile> {
	try {
		const info = await FileSystem.getInfoAsync(FILE_URI);
		if (!info.exists) {
			return { version: 2, ownerId: null, records: [] };
		}
		const parsed: unknown = JSON.parse(
			await FileSystem.readAsStringAsync(FILE_URI),
		);
		// Version 1 was a bare array with no owner.
		if (Array.isArray(parsed)) {
			return {
				version: 2,
				ownerId: null,
				records: parsed.map(normalize),
			};
		}
		const file = parsed as Partial<StoreFile>;
		return {
			version: 2,
			ownerId: file.ownerId ?? null,
			records: Array.isArray(file.records)
				? file.records.map(normalize)
				: [],
		};
	} catch {
		// Corrupt / unreadable file: treat as empty rather than crashing the history.
		return { version: 2, ownerId: null, records: [] };
	}
}

async function writeFile(file: StoreFile): Promise<void> {
	await FileSystem.writeAsStringAsync(FILE_URI, JSON.stringify(file));
}

// Every read-modify-write goes through one queue: a late confirm or a refund can land
// while a new sale is being stored.
let queue: Promise<unknown> = Promise.resolve();

function mutate<T>(change: (file: StoreFile) => T): Promise<T> {
	const run = queue.then(async () => {
		const file = await readFile();
		const result = change(file);
		await writeFile(file);
		return result;
	});
	queue = run.catch(() => undefined);
	return run;
}

/**
 * On-device sale history, a JSON file in the document directory. It holds what the API's
 * sales don't: product names, SumUp's transaction code, declined attempts. Kept across
 * sign-ins of the same seller; another seller's sign-in wipes it.
 */
export const transactionStore = {
	/** Recorded sales, newest first — only `tenantId`'s when one is given. */
	async list(tenantId?: string | null): Promise<Transaction[]> {
		const { records } = await readFile();
		return records
			.filter((t) => tenantId === undefined || t.tenantId === tenantId)
			.sort((a, b) => b.timestamp - a.timestamp);
	},

	/** A single sale by id, or null if it isn't in the history. */
	async get(id: string): Promise<Transaction | null> {
		const { records } = await readFile();
		return records.find((t) => t.id === id) ?? null;
	},

	/** Record a sale attempt; an existing record with the same id is replaced. */
	async add(input: NewTransaction): Promise<void> {
		await mutate((file) => {
			file.records = file.records.filter((t) => t.id !== input.id);
			file.records.push({ ...input, timestamp: Date.now() });
		});
	},

	/** Patch a stored sale. Resolves false when it isn't stored on this device. */
	async update(
		id: string,
		patch: Partial<Omit<Transaction, 'id'>>,
	): Promise<boolean> {
		return mutate((file) => {
			const index = file.records.findIndex((t) => t.id === id);
			if (index < 0) {
				return false;
			}
			file.records[index] = { ...file.records[index], ...patch, id };
			return true;
		});
	},

	markRefunded(id: string): Promise<boolean> {
		return transactionStore.update(id, { status: 'refunded' });
	},

	/**
	 * Hand the history to `userId`, wiping it first if it belongs to someone else. A file
	 * with no owner predates this check: `adoptUnowned` keeps it (a resumed session, same
	 * seller as before), otherwise it is wiped like a stranger's.
	 */
	async claimForUser(
		userId: string,
		{ adoptUnowned = false }: { adoptUnowned?: boolean } = {},
	): Promise<void> {
		await mutate((file) => {
			const keep =
				file.ownerId === userId ||
				(file.ownerId === null && adoptUnowned);
			if (!keep) {
				file.records = [];
			}
			file.ownerId = userId;
		});
	},

	/** Remove the whole history. */
	async clear(): Promise<void> {
		const run = queue.then(async () => {
			try {
				await FileSystem.deleteAsync(FILE_URI, { idempotent: true });
			} catch {
				// Nothing to delete / already gone — fine.
			}
		});
		queue = run;
		await run;
	},
};
