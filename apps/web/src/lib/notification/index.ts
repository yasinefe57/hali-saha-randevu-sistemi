export * from "./errors";
export * from "./schemas";
export * from "./adapters";
export * from "./repository";
export * from "./service";

import { InMemoryAuthRepository, getAuthService } from "@/lib/auth";
import { InMemoryVenueRepository, getVenueService } from "@/lib/venue";
import { InMemoryNotificationRepository } from "./repository";
import { NotificationService } from "./service";

let activeNotificationService: NotificationService | null = null;
const inMemoryServiceByVenueRepo = new WeakMap<InMemoryVenueRepository, NotificationService>();
const inMemoryServiceByAuthRepo = new WeakMap<InMemoryAuthRepository, NotificationService>();

export function getNotificationService(): NotificationService {
  if (activeNotificationService) {
    return activeNotificationService;
  }

  const venueRepo = getVenueService().getRepository();
  const authRepo = getAuthService().getRepository();

  if (venueRepo instanceof InMemoryVenueRepository) {
    let paired = inMemoryServiceByVenueRepo.get(venueRepo);
    if (!paired) {
      paired = new NotificationService({
        notificationRepo: new InMemoryNotificationRepository({
          venueRepo,
          authRepo: authRepo instanceof InMemoryAuthRepository ? authRepo : undefined,
        }),
        venueRepo,
      });
      inMemoryServiceByVenueRepo.set(venueRepo, paired);
    }
    return paired;
  }

  if (authRepo instanceof InMemoryAuthRepository) {
    let paired = inMemoryServiceByAuthRepo.get(authRepo);
    if (!paired) {
      paired = new NotificationService({
        notificationRepo: new InMemoryNotificationRepository({ authRepo }),
      });
      inMemoryServiceByAuthRepo.set(authRepo, paired);
    }
    return paired;
  }

  activeNotificationService = new NotificationService();
  return activeNotificationService;
}

export function setNotificationServiceForTesting(service: NotificationService | null): void {
  activeNotificationService = service;
}
