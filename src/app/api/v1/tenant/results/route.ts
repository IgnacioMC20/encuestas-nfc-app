import { getResultsWorkspace } from "../../../../../lib/results-server";

export async function GET(request: Request) {
  return getResultsWorkspace(request);
}
