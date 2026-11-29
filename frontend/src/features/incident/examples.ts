// Ready-made incidents from the indexed corpus, shown as "Try:" chips.
export const INCIDENT_EXAMPLES: { service: string; severity: string; query: string }[] = [
  { service: "payment-service", severity: "SEV-1", query: "Card payments failing with 503 right after the v2.14.0 deploy" },
  { service: "auth-service", severity: "SEV-1", query: "Logins failing intermittently after the 4.3.0 deployment" },
  { service: "checkout-service", severity: "SEV-2", query: "Checkout requests hanging for up to 60 seconds" },
];
