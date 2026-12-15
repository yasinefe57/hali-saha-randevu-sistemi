export * from "./schemas";
export * from "./service";

import { BookingService } from "./service";

let activeBookingService: BookingService | null = null;

export function getBookingService(): BookingService {
  if (!activeBookingService) {
    activeBookingService = new BookingService();
  }
  return activeBookingService;
}

export function setBookingServiceForTesting(service: BookingService | null): void {
  activeBookingService = service;
}

