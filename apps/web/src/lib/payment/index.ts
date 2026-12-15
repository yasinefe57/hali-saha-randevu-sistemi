export * from "./errors";
export * from "./schemas";
export * from "./adapters";
export * from "./repository";
export * from "./service";

import { PaymentService } from "./service";

let activePaymentService: PaymentService | null = null;

export function getPaymentService(): PaymentService {
  if (!activePaymentService) {
    activePaymentService = new PaymentService();
  }
  return activePaymentService;
}

export function setPaymentServiceForTesting(service: PaymentService | null): void {
  activePaymentService = service;
}
