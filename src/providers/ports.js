import { ContractViolation } from "../contracts/party-event-money-time-v1.js";

export const PROVIDER_FINANCE_PORT_METHODS = Object.freeze([
  "submitProviderClaimObligationIntent",
  "submitProviderOpenCommitmentIntent",
  "getObligationBalanceProjection",
  "submitProviderAllocationIntent",
  "getCurrentBankFactResidualProjection",
  "getProviderCurrentAccountProjection",
  "getCustomerCollectionAllocationProjection",
]);

export function defineProviderFinancePort(adapter) {
  if (!adapter || typeof adapter !== "object" || Array.isArray(adapter)) {
    throw new ContractViolation("PROVIDER_FINANCE_PORT_REQUIRED", "provider finance adapter is required", 500);
  }
  for (const method of PROVIDER_FINANCE_PORT_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new ContractViolation(
        "PROVIDER_FINANCE_PORT_METHOD_REQUIRED",
        `provider finance adapter must implement ${method}`,
        500,
        { method },
      );
    }
  }
  return Object.freeze(Object.fromEntries(PROVIDER_FINANCE_PORT_METHODS.map((method) => [
    method,
    adapter[method].bind(adapter),
  ])));
}
