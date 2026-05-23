import React from "react";
import { type IconComponent } from "@/types/components";

interface StatsCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: IconComponent;
  trend?: {
    value: number;
    label: string;
  };
}

/**
 * Hi-fi KPI tile — mono uppercase label up top, oversized Space Grotesk
 * value as the centrepiece, optional subtitle/trend below.
 */
export default function StatsCard({ title, value, subtitle, icon: Icon, trend }: StatsCardProps) {
  const slug = title.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className="hf-card hf-kpi" data-testid={`card-stats-${slug}`}>
      <div className="k">
        <Icon className="h-3 w-3" />
        {title}
      </div>
      <div className="v" data-testid={`text-stats-value-${slug}`}>
        {value}
      </div>
      {subtitle && (
        <div className="t" data-testid={`text-stats-subtitle-${slug}`}>
          {subtitle}
        </div>
      )}
      {trend && (
        <div className="t">
          <span
            style={{
              color: trend.value >= 0 ? "var(--hf-ok)" : "var(--hf-err)",
            }}
          >
            {trend.value >= 0 ? "+" : ""}
            {trend.value}
          </span>{" "}
          {trend.label}
        </div>
      )}
    </div>
  );
}
