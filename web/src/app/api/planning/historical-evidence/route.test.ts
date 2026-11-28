import { beforeEach, describe, expect, it, vi } from "vitest";
const deps = vi.hoisted(() => ({ admin: vi.fn(), search: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: deps.admin }));
vi.mock("@/services/historical-evidence", () => ({ searchHistoricalEvidence: deps.search }));
import { GET } from "./route";
import { ServiceError } from "@/services/errors";
const request = (query = "") => new Request(`http://localhost/api/planning/historical-evidence?${query}`);
beforeEach(() => { vi.resetAllMocks(); deps.admin.mockResolvedValue("scheduler@unc.edu"); deps.search.mockResolvedValue({ total: 336, records: [], matchedTotal: 0 }); });
describe("historical evidence API", () => {
  it("rechecks scheduler authority on every lookup and disables response caching", async () => {
    expect((await GET(request())).status).toBe(200);
    deps.admin.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(403); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.search).toHaveBeenCalledTimes(1); expect(deps.admin).toHaveBeenCalledTimes(2);
  });
  it("returns bounded parsed query evidence and empty initial lookup", async () => {
    const response = await GET(request("query=Montek+Singh&beforeTerm=2027SP&offset=25&limit=25"));
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.search).toHaveBeenCalledWith({ query: "Montek Singh", beforeTerm: "2027SP", offset: 25, limit: 25 });
    expect(await response.json()).toMatchObject({ total: 336 });
    await GET(request()); expect(deps.search).toHaveBeenLastCalledWith({});
  });
  it("rejects duplicate, forged and malformed numeric parameters before querying", async () => {
    for (const query of ["query=a&query=b", "instructorId=forged", "limit=1e2", "offset=", "limit=-1"]) expect((await GET(request(query))).status).toBe(400);
    expect(deps.search).not.toHaveBeenCalled();
  });
  it("preserves service status and hides unexpected internal errors", async () => {
    deps.search.mockRejectedValueOnce(new ServiceError("Invalid term", 400));
    expect((await GET(request())).status).toBe(400);
    deps.search.mockRejectedValueOnce(new Error("database private details"));
    const response = await GET(request()); expect(response.status).toBe(500); expect(JSON.stringify(await response.json())).not.toContain("database private details");
  });
});
