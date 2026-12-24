"use client";

import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { useTranslations } from "next-intl";
import { formatBytes } from "@/lib/utils";

interface BandwidthChartProps {
  data: { date: string; bytes: number }[];
}

interface BandwidthTooltipPayload {
  value?: number;
}

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: BandwidthTooltipPayload[];
  label?: string;
}) => {
  const t = useTranslations("Charts");

  if (active && payload && payload.length) {
    return (
      <div className="bg-popover border border-border text-popover-foreground p-3 rounded-lg shadow-xl text-sm">
        <p className="font-semibold mb-1">{label}</p>
        <p className="text-xs text-muted-foreground">
          {t("bandwidth")}:{" "}
          <span className="text-foreground font-medium">
            {formatBytes(payload?.[0]?.value || 0)}
          </span>
        </p>
      </div>
    );
  }
  return null;
};

const BandwidthChart: React.FC<BandwidthChartProps> = ({ data }) => {
  return (
    <ResponsiveContainer width="100%" height={250}>
      <BarChart
        data={data}
        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
      >
        <CartesianGrid
          strokeDasharray="3 3"
          stroke="hsl(var(--border))"
          vertical={false}
        />
        <XAxis
          dataKey="date"
          stroke="hsl(var(--muted-foreground))"
          fontSize={10}
          tickLine={false}
          axisLine={false}
          interval={4}
        />
        <YAxis
          stroke="hsl(var(--muted-foreground))"
          fontSize={10}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => formatBytes(v)}
        />
        <Tooltip content={<CustomTooltip />} />
        <Bar
          dataKey="bytes"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={20}
        />
      </BarChart>
    </ResponsiveContainer>
  );
};

export default BandwidthChart;
