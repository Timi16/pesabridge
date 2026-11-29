"use client";
import type { ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";

const KEY = "pb_test_wallet";
export const TEST_WALLET_ID = "pesabridge-test";

/** A throwaway Testnet wallet that lives in this browser, offered inside the kit's own list. */
export async function testWallet(): Promise<ModuleInterface> {
  const { Keypair, TransactionBuilder } = await import("@stellar/stellar-sdk");
  const key = () => {
    let s = localStorage.getItem(KEY);
    if (!s) localStorage.setItem(KEY, (s = Keypair.random().secret()));
    return Keypair.fromSecret(s);
  };
  const no = async (): Promise<never> => {
    throw { code: -3, message: "Not supported by the test wallet" };
  };
  return {
    moduleType: "HOT_WALLET" as ModuleInterface["moduleType"],
    productId: TEST_WALLET_ID,
    productName: "Test wallet (this browser)",
    productUrl: location.origin,
    productIcon: `${location.origin}/icon.svg`,
    isAvailable: async () => true,
    getAddress: async () => ({ address: key().publicKey() }),
    getNetwork: async () => ({ network: "TESTNET", networkPassphrase: "Test SDF Network ; September 2015" }),
    signTransaction: async (xdr, opts) => {
      const t = TransactionBuilder.fromXDR(xdr, opts?.networkPassphrase ?? "Test SDF Network ; September 2015");
      t.sign(key());
      return { signedTxXdr: t.toXDR(), signerAddress: key().publicKey() };
    },
    signAuthEntry: no,
    signMessage: no,
    signAndSubmitTransaction: no,
  } as ModuleInterface;
}
