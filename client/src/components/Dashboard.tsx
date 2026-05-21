import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import DashboardOverview from "./DashboardOverview";
import { type Game } from "@shared/schema";

export default function Dashboard() {
  const { data: games = [] } = useQuery<Game[]>({
    queryKey: ["/api/games?includeHidden=false"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/games");
      return response.json();
    },
  });

  return (
    <div className="h-full overflow-auto p-6" data-testid="layout-dashboard">
      <DashboardOverview games={games} />
    </div>
  );
}
