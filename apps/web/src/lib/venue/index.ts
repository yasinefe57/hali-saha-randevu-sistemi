export * from "./errors";
export * from "./schemas";
export * from "./repository";
export * from "./service";

import { VenueService } from "./service";

let activeVenueService: VenueService | null = null;

export function getVenueService(): VenueService {
  if (!activeVenueService) {
    activeVenueService = new VenueService();
  }
  return activeVenueService;
}

export function setVenueServiceForTesting(service: VenueService | null): void {
  activeVenueService = service;
}

