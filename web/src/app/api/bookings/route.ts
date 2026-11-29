import { bookingAction } from "@/lib/api";
import { createBooking } from "@/services/bookings";
import { BookingBody } from "./schema";

// POST /api/bookings — reserve a room
export async function POST(request: Request) {
  return bookingAction(request, BookingBody, ({ dryRun, ...input }, authority) => createBooking(input, { ...authority, dryRun }));
}
