import { z } from "zod";
import { bookingAction } from "@/lib/api";
import { cancelBookings } from "@/services/bookings";

// POST /api/bookings/cancel { ids } — cancel bookings (one date or several)
export async function POST(request: Request) {
  return bookingAction(request, z.object({ ids: z.array(z.string().min(1)).min(1) }).strict(), ({ ids }, authority) => cancelBookings(ids, authority));
}
