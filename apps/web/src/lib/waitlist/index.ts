export * from "./errors";
export * from "./schemas";
export * from "./repository";
export * from "./service";

import { InMemoryVenueRepository, getVenueService } from "@/lib/venue";
import { InMemoryWaitlistRepository } from "./repository";
import { WaitlistService } from "./service";

let activeWaitlistService: WaitlistService | null = null;
const inMemoryServiceByVenueRepo = new WeakMap<InMemoryVenueRepository, WaitlistService>();

export function getWaitlistService(): WaitlistService {
  if (activeWaitlistService) {
    return activeWaitlistService;
  }

  const venueRepo = getVenueService().getRepository();
  if (venueRepo instanceof InMemoryVenueRepository) {
    let paired = inMemoryServiceByVenueRepo.get(venueRepo);
    if (!paired) {
      paired = new WaitlistService({
        waitlistRepo: new InMemoryWaitlistRepository(venueRepo),
        venueRepo,
      });
      inMemoryServiceByVenueRepo.set(venueRepo, paired);
    }
    return paired;
  }

  activeWaitlistService = new WaitlistService();
  return activeWaitlistService;
}

export function setWaitlistServiceForTesting(service: WaitlistService | null): void {
  activeWaitlistService = service;
}
