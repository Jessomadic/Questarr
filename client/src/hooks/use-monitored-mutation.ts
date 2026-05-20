import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface MonitoredMutationResponse {
  monitored: boolean;
}

interface MonitoredMutationPayload {
  gameId: string;
  monitored: boolean;
}

/**
 * Toggles whether Questarr auto-searches for releases of a given game.
 * Invalidates the /api/games cache on success so cover bookmarks update.
 */
export function useMonitoredMutation() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  return useMutation<MonitoredMutationResponse, Error, MonitoredMutationPayload>({
    mutationFn: async ({ gameId, monitored }) => {
      const response = await apiRequest("PATCH", `/api/games/${gameId}/monitored`, {
        monitored,
      });
      return (await response.json()) as MonitoredMutationResponse;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/games"] });
      toast({
        description: data.monitored
          ? "Monitoring enabled — Questarr will auto-search for releases"
          : "Monitoring paused — manual search only",
      });
    },
    onError: () => {
      toast({
        description: "Failed to update monitor state",
        variant: "destructive",
      });
    },
  });
}
