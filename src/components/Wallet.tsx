"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { testWallet } from "./testWallet";

export type Account = { wallet: string; exists: boolean; trustline: boolean; authorized: boolean; usdc: string; spendable: string; xlm: string; canPayFee: boolean; treasury: string };
type Session = { token: string; wallet: string; walletId: string };
export class ApiError extends Error {
  code: string;
  status: number;
  constructor(m: string, code: string, status: number) {
    super(m);
    this.code = code;
    this.status = status;
  }
}
type Ctx = {
  ready: boolean;
  session: Session | null;
  account: Account | null;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
  call: <T = any>(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) => Promise<T>;
  sign: (xdr: string) => Promise<string>;
};
const C = createContext<Ctx | null>(null);
export const useWallet = () => useContext(C)!;

const KEY = "pb_session";
const TESTNET = "Test SDF Network ; September 2015";

async function loadKit() {
  // Only the wallets our users need. The kit's full set also wakes up MetaMask and others on load.
  const [{ StellarWalletsKit }, { Networks }, { VarialModule }, { AlbedoModule }, { xBullModule }, { RabetModule }, { HanaModule }] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit"),
    import("@creit.tech/stellar-wallets-kit/types"),
    import("@creit.tech/stellar-wallets-kit/modules/varial"),
    import("@creit.tech/stellar-wallets-kit/modules/albedo"),
    import("@creit.tech/stellar-wallets-kit/modules/xbull"),
    import("@creit.tech/stellar-wallets-kit/modules/rabet"),
    import("@creit.tech/stellar-wallets-kit/modules/hana"),
  ]);
  const extra = process.env.NEXT_PUBLIC_TEST_WALLET === "0" ? [] : [await testWallet()];
  StellarWalletsKit.init({ modules: [new VarialModule(), new AlbedoModule(), new xBullModule(), new RabetModule(), new HanaModule(), ...extra], network: Networks.TESTNET });
  return StellarWalletsKit;
}
let kit: ReturnType<typeof loadKit> | null = null;
const getKit = () => (kit ??= loadKit().catch((e) => ((kit = null), Promise.reject(e))));

export class WindowBlocked extends Error {
  constructor() {
    super("Your browser blocked the wallet window. Press the button again to open it.");
  }
}

/** Some wallets sign in a window. Browsers block one opened too long after a click, and the wallet then never answers. */
async function orBlocked<T>(ask: () => Promise<T>): Promise<T> {
  const open = window.open;
  try {
    return await new Promise<T>((ok, no) => {
      window.open = (...a) => {
        const w = open.apply(window, a);
        if (!w) no(new WindowBlocked());
        return w;
      };
      ask().then(ok, no);
    });
  } finally {
    window.open = open;
  }
}

const message = (e: unknown): string => {
  if (e instanceof ApiError || e instanceof WindowBlocked) return e.message;
  const m = (e as any)?.message;
  return typeof m === "string" && m ? m : "The wallet did not respond.";
};
const dismissed = (e: unknown) => !(e instanceof WindowBlocked) && /clos|reject|declin|cancel|denied/i.test(message(e));

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef<Session | null>(null);
  const half = useRef<{ address: string; xdr: string; until: number } | null>(null);
  live.current = session;

  const clear = useCallback(() => {
    sessionStorage.removeItem(KEY);
    setSession(null);
    setAccount(null);
  }, []);

  const call = useCallback<Ctx["call"]>(
    async (path, init = {}) => {
      const s = live.current;
      let r: Response;
      try {
        r = await fetch(path, {
          method: init.method ?? (init.body === undefined ? "GET" : "POST"),
          headers: { ...(init.body === undefined ? {} : { "Content-Type": "application/json" }), ...(s ? { Authorization: `Bearer ${s.token}` } : {}), ...init.headers },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
      } catch {
        throw new ApiError("You seem to be offline. Try again.", "offline", 0);
      }
      const b = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 401 && b.code === "signed_out") clear();
        throw new ApiError(b.error ?? "Something went wrong. Try again.", b.code ?? "unknown", r.status);
      }
      return b;
    },
    [clear],
  );

  const refresh = useCallback(async () => {
    if (live.current) setAccount(await call<Account>("/api/account"));
  }, [call]);

  useEffect(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
      if (s?.token) setSession(s);
    } catch {
      /* start signed out */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (session) refresh().catch((e) => setError(message(e)));
  }, [session, refresh]);

  const checkNetwork = async (k: Awaited<ReturnType<typeof getKit>>) => {
    let n: { networkPassphrase: string } | null = null;
    try {
      n = await k.getNetwork();
    } catch {
      return; // some wallets cannot say; the server still rejects other networks
    }
    if (n?.networkPassphrase && n.networkPassphrase !== TESTNET) throw new Error("Your wallet is on another network. Switch it to Testnet and try again.");
  };

  const connect = useCallback(async () => {
    setError(null);
    setConnecting(true);
    try {
      const k = await getKit();
      if (!half.current || half.current.until < Date.now()) {
        const { address } = await k.authModal();
        await checkNetwork(k);
        half.current = { address, xdr: (await call<{ xdr: string }>("/api/auth/challenge", { body: { address } })).xdr, until: Date.now() + 120_000 };
      }
      const { address, xdr } = half.current; // kept if the browser blocks the wallet's window, so the next press goes straight to signing
      const { signedTxXdr } = await orBlocked(() => k.signTransaction(xdr, { networkPassphrase: TESTNET, address }));
      half.current = null;
      const s = await call<{ token: string; wallet: string }>("/api/auth/verify", { body: { xdr: signedTxXdr } });
      const next = { ...s, walletId: k.selectedModule.productId };
      sessionStorage.setItem(KEY, JSON.stringify(next));
      setSession(next);
    } catch (e) {
      if (!(e instanceof WindowBlocked)) half.current = null;
      if (!dismissed(e)) setError(message(e));
    } finally {
      setConnecting(false);
    }
  }, [call]);

  const disconnect = useCallback(() => {
    call("/api/auth/signout", { method: "POST", body: {} }).catch(() => {});
    getKit().then((k) => k.disconnect()).catch(() => {});
    clear();
  }, [call, clear]);

  const sign = useCallback(async (xdr: string) => {
    const s = live.current;
    if (!s) throw new Error("Connect your wallet first.");
    const k = await getKit();
    k.setWallet(s.walletId);
    await checkNetwork(k);
    try {
      return (await orBlocked(() => k.signTransaction(xdr, { networkPassphrase: TESTNET, address: s.wallet }))).signedTxXdr;
    } catch (e) {
      if (e instanceof WindowBlocked) throw e;
      throw new Error(dismissed(e) ? "You did not sign. Nothing was sent." : message(e));
    }
  }, []);

  const value = useMemo(() => ({ ready, session, account, connecting, error, connect, disconnect, refresh, call, sign }), [ready, session, account, connecting, error, connect, disconnect, refresh, call, sign]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
