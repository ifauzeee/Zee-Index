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
import { useLocale } from "next-intl";
import type { DayOfWeekDownload } from "@/lib/adminStats";

interface ChartProps {
  data: DayOfWeekDownload[];
}

const DayOfWeekChart: React.FC<ChartProps> = ({ data }) => {
  const weekday = new Intl.DateTimeFormat(useLocale(), {
    weekday: "short",
    timeZone: "UTC",
  });
  // The API lists the days from Sunday; 1 January 2023 was one.
  const days = data.map((day, index) => ({
    ...day,
    name: weekday.format(Date.UTC(2023, 0, 1 + index)),
  }));

  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart
        data={days}
        margin={{ top: 5, right: 20, left: -20, bottom: 5 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
        <XAxis
          dataKey="name"
          stroke="hsl(var(--muted-foreground))"
          fontSize={12}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          stroke="hsl(var(--muted-foreground))"
          fontSize={12}
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: "hsl(var(--background))",
            borderColor: "hsl(var(--border))",
            borderRadius: "0.5rem",
          }}
        />
        <Bar
          dataKey="downloads"
          fill="hsl(var(--primary))"
          radius={[4, 4, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
};

export default DayOfWeekChart;
