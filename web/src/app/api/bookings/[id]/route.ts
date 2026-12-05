import { bookingAction } from "@/lib/api";
import { updateBooking } from "@/services/bookings";
import { BookingBody } from "../schema";

// PATCH /api/bookings/:id — change a booking made in this app
export async function PATCH(request: Request, ctx: RouteContext<"/api/bookings/[id]">) {
  const { id } = await ctx.params;
  return bookingAction(request, BookingBody, ({ dryRun, ...input }, authority) => updateBooking(id, input, { ...authority, dryRun }));
}
