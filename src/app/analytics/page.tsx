'use client';

import React from 'react';
import { FacultyAnalyticsDashboard } from '@/components/analytics/FacultyAnalyticsDashboard';
import { BarChart3 } from 'lucide-react';

export default function FacultyAnalyticsPage() {
  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-extrabold text-foreground tracking-tight">
              Faculty Workload Analytics
            </h1>
            <span className="text-xs font-bold font-mono px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
              Live Schedule Insights
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Real-time breakdown of weekly teaching hours, lecture vs. practical load, quota
            utilization, and daily distribution across all faculty members.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted font-medium bg-surface px-3 py-1.5 rounded-xl border border-border shrink-0">
          <BarChart3 className="w-4 h-4 text-primary" />
          <span>Deduplicated Multi-Class Load</span>
        </div>
      </div>

      <FacultyAnalyticsDashboard />
    </div>
  );
}
