'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useTimetableStore } from '@/lib/store';
import {
  calculateFacultyAllocatedHours,
  assignmentIncludesFaculty,
} from '@/lib/conflict-checker';
import { DAYS } from '@/lib/constants';
import { cn, getFacultyInitials, getSubjectInitials, isLabAssignment } from '@/lib/utils';
import { Day } from '@/types/timetable';
import {
  Users,
  Clock,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Search,
  BookOpen,
  FlaskConical,
  Layers,
  ArrowUpDown,
  Printer,
  Database,
} from 'lucide-react';

type LoadStatus = 'overloaded' | 'optimal' | 'low' | 'unassigned';
type FilterStatus = 'all' | LoadStatus;
type SortOption = 'hours-desc' | 'hours-asc' | 'util-desc' | 'name-asc';

interface FacultyMetric {
  id: string;
  name: string;
  initials: string;
  designation: string;
  roles: string[];
  email?: string;
  contactNumber: string;
  maxWeeklyHours: number;
  allocatedHours: number;
  utilizationPct: number;
  lectureHours: number;
  labHours: number;
  multiSubjectHours: number;
  dailyHours: Record<Day, number>;
  scheduledSubjectIds: string[];
  mappedSubjectIds: string[];
  scheduledClassIds: string[];
  status: LoadStatus;
}

export function FacultyAnalyticsDashboard() {
  const faculty = useTimetableStore((s) => s.faculty);
  const subjects = useTimetableStore((s) => s.subjects);
  const classes = useTimetableStore((s) => s.classes);
  const assignments = useTimetableStore((s) => s.assignments);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [sortBy, setSortBy] = useState<SortOption>('hours-desc');

  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );
  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c])),
    [classes]
  );

  const metrics = useMemo<FacultyMetric[]>(() => {
    return faculty.map((f) => {
      const allocatedHours = calculateFacultyAllocatedHours(f.id, assignments);
      const maxHours = f.maxWeeklyHours || 20;
      const utilizationPct = maxHours > 0 ? Math.round((allocatedHours / maxHours) * 100) : 0;

      const dailyHours: Record<Day, number> = {
        Mon: 0,
        Tue: 0,
        Wed: 0,
        Thu: 0,
        Fri: 0,
        Sat: 0,
      };

      let lectureHours = 0;
      let labHours = 0;
      let multiSubjectHours = 0;

      const seenSharedGroups = new Set<string>();
      const scheduledSubjectSet = new Set<string>();
      const scheduledClassSet = new Set<string>();

      for (const a of assignments) {
        if (a.isRecess) continue;
        if (!assignmentIncludesFaculty(a, f.id)) continue;

        const resolvedClassId = a.targetType === 'class' ? a.targetId : a.classId;
        if (resolvedClassId) scheduledClassSet.add(resolvedClassId);

        if (a.multiSubjects && a.multiSubjects.length > 0) {
          for (const item of a.multiSubjects) {
            if (item.facultyId === f.id && item.subjectId) {
              scheduledSubjectSet.add(item.subjectId);
            }
          }
        } else if (a.advancedLabSubjects && a.advancedLabSubjects.length > 0) {
          for (const subj of a.advancedLabSubjects) {
            if (subj.batches.some((b) => b.facultyId === f.id) && subj.subjectId) {
              scheduledSubjectSet.add(subj.subjectId);
            }
          }
        } else if (a.labBatches && a.labBatches.length > 0) {
          for (const b of a.labBatches) {
            if (b.facultyId === f.id && b.subjectId) {
              scheduledSubjectSet.add(b.subjectId);
            }
          }
        } else if (a.subjectId) {
          scheduledSubjectSet.add(a.subjectId);
        }

        // Deduplicate shared slots when summing hours
        if (a.sharedGroupId) {
          if (seenSharedGroups.has(a.sharedGroupId)) continue;
          seenSharedGroups.add(a.sharedGroupId);
        }

        const dur = a.duration || 1;
        dailyHours[a.day] = (dailyHours[a.day] || 0) + dur;

        if (a.multiSubjects && a.multiSubjects.length > 0) {
          multiSubjectHours += dur;
        } else if (isLabAssignment(a, subjects)) {
          labHours += dur;
        } else {
          lectureHours += dur;
        }
      }

      let status: LoadStatus = 'optimal';
      if (allocatedHours === 0) {
        status = 'unassigned';
      } else if (allocatedHours > maxHours) {
        status = 'overloaded';
      } else if (utilizationPct < 60) {
        status = 'low';
      }

      return {
        id: f.id,
        name: f.name,
        initials: getFacultyInitials(f),
        designation: f.designation,
        roles: f.roles || [],
        email: f.email,
        contactNumber: f.contactNumber,
        maxWeeklyHours: maxHours,
        allocatedHours,
        utilizationPct,
        lectureHours,
        labHours,
        multiSubjectHours,
        dailyHours,
        scheduledSubjectIds: Array.from(scheduledSubjectSet),
        mappedSubjectIds: f.subjectIds || [],
        scheduledClassIds: Array.from(scheduledClassSet),
        status,
      };
    });
  }, [faculty, assignments, subjects]);

  const summary = useMemo(() => {
    const totalFaculty = metrics.length;
    const totalHours = metrics.reduce((acc, m) => acc + m.allocatedHours, 0);
    const totalCapacity = metrics.reduce((acc, m) => acc + m.maxWeeklyHours, 0);
    const totalLecture = metrics.reduce((acc, m) => acc + m.lectureHours, 0);
    const totalLab = metrics.reduce((acc, m) => acc + m.labHours, 0);
    const totalMulti = metrics.reduce((acc, m) => acc + m.multiSubjectHours, 0);
    const avgHours = totalFaculty > 0 ? +(totalHours / totalFaculty).toFixed(1) : 0;
    const avgUtil = totalCapacity > 0 ? Math.round((totalHours / totalCapacity) * 100) : 0;

    const overloadedCount = metrics.filter((m) => m.status === 'overloaded').length;
    const optimalCount = metrics.filter((m) => m.status === 'optimal').length;
    const lowCount = metrics.filter((m) => m.status === 'low').length;
    const unassignedCount = metrics.filter((m) => m.status === 'unassigned').length;

    const dailyTotals: Record<Day, number> = {
      Mon: 0,
      Tue: 0,
      Wed: 0,
      Thu: 0,
      Fri: 0,
      Sat: 0,
    };
    for (const m of metrics) {
      for (const day of DAYS) {
        dailyTotals[day] += m.dailyHours[day];
      }
    }
    const maxDailyTotal = Math.max(1, ...Object.values(dailyTotals));

    return {
      totalFaculty,
      totalHours,
      totalCapacity,
      totalLecture,
      totalLab,
      totalMulti,
      avgHours,
      avgUtil,
      overloadedCount,
      optimalCount,
      lowCount,
      unassignedCount,
      dailyTotals,
      maxDailyTotal,
    };
  }, [metrics]);

  const filteredMetrics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = metrics.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      const subjectNames = m.scheduledSubjectIds
        .map((id) => subjectMap.get(id)?.name || '')
        .join(' ')
        .toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.initials.toLowerCase().includes(q) ||
        (m.email && m.email.toLowerCase().includes(q)) ||
        subjectNames.includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'hours-desc') return b.allocatedHours - a.allocatedHours;
      if (sortBy === 'hours-asc') return a.allocatedHours - b.allocatedHours;
      if (sortBy === 'util-desc') return b.utilizationPct - a.utilizationPct;
      return a.name.localeCompare(b.name);
    });
  }, [metrics, searchQuery, statusFilter, sortBy, subjectMap]);

  const statusBadge = (status: LoadStatus) => {
    switch (status) {
      case 'overloaded':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
            <AlertTriangle className="w-3 h-3" />
            Overloaded
          </span>
        );
      case 'optimal':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            Optimal
          </span>
        );
      case 'low':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
            Low Load
          </span>
        );
      case 'unassigned':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-surface-subtle text-muted-foreground border border-border">
            Unassigned
          </span>
        );
    }
  };

  const progressBarColor = (status: LoadStatus) => {
    switch (status) {
      case 'overloaded':
        return 'bg-red-500';
      case 'optimal':
        return 'bg-emerald-500';
      case 'low':
        return 'bg-amber-500';
      case 'unassigned':
        return 'bg-border';
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 shadow-subtle">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total Faculty
            </span>
            <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {summary.totalFaculty}
            </span>
            <span className="text-xs text-muted font-medium">
              {summary.totalFaculty - summary.unassignedCount} active in schedule
            </span>
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-subtle">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Scheduled Hours
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {summary.totalHours}h
            </span>
            <span className="text-xs text-muted font-medium">
              of {summary.totalCapacity}h total quota
            </span>
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-subtle">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Average Load
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {summary.avgHours}h
            </span>
            <span className="text-xs text-muted font-medium">
              {summary.avgUtil}% avg utilization
            </span>
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-subtle">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Load Distribution
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-bold">
            <span className="px-2 py-0.5 rounded-lg bg-red-50 text-red-700 border border-red-200">
              {summary.overloadedCount} Over
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
              {summary.optimalCount} Optimal
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
              {summary.lowCount + summary.unassignedCount} Low/Idle
            </span>
          </div>
        </div>
      </div>

      {/* Weekly Breakdown & Session Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-surface border border-border rounded-2xl p-5 shadow-subtle">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-foreground">
                Weekly Faculty Teaching Load (Mon – Sat)
              </h2>
              <p className="text-xs text-muted">
                Aggregate faculty hours scheduled per day across all departments
              </p>
            </div>
          </div>
          <div className="grid grid-cols-6 gap-3 items-end h-36 pt-4">
            {DAYS.map((day) => {
              const hrs = summary.dailyTotals[day];
              const heightPct = Math.max(8, Math.round((hrs / summary.maxDailyTotal) * 100));
              return (
                <div key={day} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-xs font-bold text-foreground font-mono">
                    {hrs}h
                  </span>
                  <div className="w-full max-w-[44px] bg-surface-subtle rounded-lg h-24 flex items-end overflow-hidden border border-border/60">
                    <div
                      className="w-full bg-primary/85 rounded-t-md transition-all duration-300"
                      style={{ height: `${hrs === 0 ? 4 : heightPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-bold text-muted-foreground uppercase">
                    {day}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-surface border border-border rounded-2xl p-5 shadow-subtle flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-foreground mb-1">
              Session Type Breakdown
            </h2>
            <p className="text-xs text-muted mb-4">
              Total faculty hours by teaching format
            </p>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-subtle border border-border">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-primary" />
                  <span className="text-xs font-semibold text-foreground">
                    1-Hr Lectures
                  </span>
                </div>
                <span className="text-sm font-extrabold font-mono text-foreground">
                  {summary.totalLecture}h
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-subtle border border-border">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs font-semibold text-foreground">
                    2-Hr Practicals / Labs
                  </span>
                </div>
                <span className="text-sm font-extrabold font-mono text-foreground">
                  {summary.totalLab}h
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-subtle border border-border">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-purple-600" />
                  <span className="text-xs font-semibold text-foreground">
                    Multi-Subject Slots
                  </span>
                </div>
                <span className="text-sm font-extrabold font-mono text-foreground">
                  {summary.totalMulti}h
                </span>
              </div>
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-border flex items-center justify-between gap-2">
            <Link
              href="/print"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Faculty Schedules
            </Link>
            <Link
              href="/data"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <Database className="w-3.5 h-3.5" />
              Manage Faculty
            </Link>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-surface border border-border rounded-2xl p-4 shadow-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search faculty by name, initials, email, or subject..."
            className="w-full h-9 pl-9 pr-3 text-sm rounded-xl border border-border bg-surface-subtle text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: `All (${metrics.length})` },
              { id: 'overloaded', label: `Overloaded (${summary.overloadedCount})` },
              { id: 'optimal', label: `Optimal (${summary.optimalCount})` },
              { id: 'low', label: `Low (${summary.lowCount})` },
              { id: 'unassigned', label: `Idle (${summary.unassignedCount})` },
            ] as { id: FilterStatus; label: string }[]
          ).map((pill) => (
            <button
              key={pill.id}
              onClick={() => setStatusFilter(pill.id)}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all',
                statusFilter === pill.id
                  ? 'bg-primary text-white border-primary shadow-subtle'
                  : 'bg-surface-subtle text-muted-foreground border-border hover:text-foreground'
              )}
            >
              {pill.label}
            </button>
          ))}

          <div className="flex items-center gap-1.5 pl-2 border-l border-border">
            <ArrowUpDown className="w-3.5 h-3.5 text-muted" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort faculty analytics"
              className="h-8 px-2 text-xs font-semibold rounded-lg border border-border bg-surface-subtle text-foreground focus:outline-none"
            >
              <option value="hours-desc">Highest Hours</option>
              <option value="hours-asc">Lowest Hours</option>
              <option value="util-desc">Highest Utilization %</option>
              <option value="name-asc">Name (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Faculty Workload Table */}
      <div className="bg-surface border border-border rounded-2xl shadow-subtle overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-subtle border-b border-border text-xs font-bold text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="p-4">Faculty</th>
                <th className="p-4">Weekly Load & Quota</th>
                <th className="p-4">Breakdown</th>
                <th className="p-4">Daily Hours (Mon–Sat)</th>
                <th className="p-4">Subjects & Classes</th>
                <th className="p-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredMetrics.map((m) => (
                <tr key={m.id} className="hover:bg-surface-hover transition-colors">
                  <td className="p-4">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-black px-2 py-1 rounded-lg bg-primary/10 text-primary border border-primary/20 shrink-0">
                        {m.initials}
                      </span>
                      <div>
                        <div className="font-bold text-foreground">{m.name}</div>
                        <div className="text-[11px] text-muted">
                          {m.designation}
                          {m.roles.length > 0 ? ` • ${m.roles.join(', ')}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="p-4 min-w-[180px]">
                    <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                      <span className="font-mono text-foreground">
                        {m.allocatedHours} / {m.maxWeeklyHours} hrs
                      </span>
                      <span
                        className={cn(
                          'font-mono',
                          m.status === 'overloaded'
                            ? 'text-red-600'
                            : m.status === 'optimal'
                            ? 'text-emerald-600'
                            : 'text-muted-foreground'
                        )}
                      >
                        {m.utilizationPct}%
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-surface-subtle overflow-hidden border border-border/60">
                      <div
                        className={cn('h-full rounded-full transition-all', progressBarColor(m.status))}
                        style={{ width: `${Math.min(100, m.utilizationPct)}%` }}
                      />
                    </div>
                  </td>

                  <td className="p-4">
                    <div className="flex flex-wrap gap-1 text-[11px] font-mono font-semibold">
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                        L: {m.lectureHours}h
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                        P: {m.labHours}h
                      </span>
                      {m.multiSubjectHours > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                          M: {m.multiSubjectHours}h
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="p-4">
                    <div className="flex items-center gap-1">
                      {DAYS.map((day) => {
                        const h = m.dailyHours[day];
                        return (
                          <div
                            key={day}
                            title={`${day}: ${h}h`}
                            className={cn(
                              'w-7 py-1 rounded-md text-center text-[10px] font-mono font-bold border',
                              h === 0
                                ? 'bg-surface-subtle text-muted border-border/60'
                                : h >= 5
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-primary/10 text-primary border-primary/20'
                            )}
                          >
                            <div>{day.slice(0, 1)}</div>
                            <div>{h}</div>
                          </div>
                        );
                      })}
                    </div>
                  </td>

                  <td className="p-4 max-w-[240px]">
                    {m.scheduledSubjectIds.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {m.scheduledSubjectIds.map((sid) => {
                          const subj = subjectMap.get(sid);
                          if (!subj) return null;
                          return (
                            <span
                              key={sid}
                              title={subj.name}
                              className="px-1.5 py-0.5 rounded-md bg-surface-subtle border border-border text-[11px] font-semibold text-foreground"
                            >
                              {getSubjectInitials(subj)}
                            </span>
                          );
                        })}
                        {m.scheduledClassIds.length > 0 && (
                          <span className="text-[11px] text-muted self-center ml-1">
                            ({m.scheduledClassIds
                              .map((cid) => classMap.get(cid)?.name)
                              .filter(Boolean)
                              .slice(0, 2)
                              .join(', ')}
                            {m.scheduledClassIds.length > 2
                              ? ` +${m.scheduledClassIds.length - 2}`
                              : ''})
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted italic">No scheduled slots</span>
                    )}
                  </td>

                  <td className="p-4 text-right">{statusBadge(m.status)}</td>
                </tr>
              ))}

              {filteredMetrics.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-muted">
                    No faculty members match the current search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
