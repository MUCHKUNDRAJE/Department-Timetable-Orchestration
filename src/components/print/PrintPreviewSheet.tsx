'use client';

import React, { forwardRef } from 'react';
import Image from 'next/image';
import { INSTITUTION_INFO, DAYS, TIME_SLOTS } from '@/lib/constants';
import { CollegeClass, Lab, Room, Faculty, Subject, Assignment, PrintMode, Day } from '@/types/timetable';
import { Building2, UserCheck, BookOpen, Clock, CalendarDays } from 'lucide-react';
import { cn, getSubjectInitials, getFacultyInitials, getVenueDisplay, isLabAssignment } from '@/lib/utils';
import { useTimetableStore } from '@/lib/store';

interface PrintPreviewSheetProps {
  mode: PrintMode;
  targetId: string;
  classes: CollegeClass[];
  labs: Lab[];
  rooms: Room[];
  facultyList: Faculty[];
  subjects: Subject[];
  assignments: Assignment[];
}

export const PrintPreviewSheet = forwardRef<HTMLDivElement, PrintPreviewSheetProps>(
  ({ mode, targetId, classes, labs, rooms, facultyList, subjects, assignments }, ref) => {
    const storeAcademicSession = useTimetableStore((s) => s.academicSession);
    const timetableVersion = useTimetableStore((s) => s.timetableVersion);
    const activeSession = storeAcademicSession || INSTITUTION_INFO.academicYear;

    // Determine Target Title, Subtitle and Type
    let title = '';
    let subtitle = '';
    let entityType = '';

    if (mode === 'ug') {
      const cls = classes.find((c) => c.id === targetId) || classes[0];
      entityType = 'UNDERGRADUATE CLASS TIMETABLE';
      title = cls ? `${cls.name} (Semester ${cls.semester} - Section ${cls.section})` : 'Class Timetable';
      const batchStr = cls?.batches && cls.batches.length > 0
        ? ` | Batches: ${cls.batches.map((b) => `${b.name} [${b.fromRollNo}-${b.toRollNo}]`).join(', ')}`
        : '';
      subtitle = `Strength: ${cls?.studentCount || 60} Students${batchStr}`;
    } else if (mode === 'lab') {
      const lab = labs.find((l) => l.id === targetId) || labs[0];
      entityType = 'LABORATORY UTILIZATION SCHEDULE';
      title = lab ? lab.name : 'Lab Timetable';
      subtitle = `Capacity: ${lab?.capacity || 30} Workstations | Location: ${lab?.location || 'Main Block'}`;
    } else if (mode === 'room') {
      const room = rooms.find((r) => r.id === targetId) || rooms[0];
      entityType = 'CLASSROOM ALLOCATION SCHEDULE';
      title = room ? `Room ${room.name}` : 'Room Timetable';
      subtitle = `Seating Capacity: ${room?.capacity || 70} | Building: ${room?.building || 'Main Wing'}`;
    } else {
      const fac = facultyList.find((f) => f.id === targetId) || facultyList[0];
      entityType = 'FACULTY INDIVIDUAL WORKLOAD TIMETABLE';
      title = fac ? `${fac.name} (${fac.designation})` : 'Faculty Timetable';
      subtitle = `Department of ${fac?.department || 'AI & DS'} | Max Allowance: ${fac?.maxWeeklyHours || 20} hrs/week`;
    }

    // Filter assignments for this specific target
    const currentAssignments = assignments.filter((a) => {
      if (mode === 'ug') {
        return (a.targetType === 'class' && a.targetId === targetId) || a.classId === targetId;
      }
      if (mode === 'lab') {
        return (
          (a.targetType === 'lab' && a.targetId === targetId) ||
          a.labId === targetId ||
          Boolean(a.labBatches?.some((b) => b.labId === targetId)) ||
          Boolean(a.advancedLabSubjects?.some((g) => g.batches.some((b) => b.labId === targetId)))
        );
      }
      if (mode === 'room') {
        return (
          (a.targetType === 'room' && a.targetId === targetId) ||
          a.roomId === targetId ||
          Boolean(a.multiSubjects?.some((m) => m.roomId === targetId))
        );
      }
      return (
        a.facultyId === targetId ||
        Boolean(a.labBatches && a.labBatches.some((b) => b.facultyId === targetId)) ||
        Boolean(a.multiSubjects && a.multiSubjects.some((m) => m.facultyId === targetId)) ||
        Boolean(a.advancedLabSubjects?.some((g) => g.batches.some((b) => b.facultyId === targetId)))
      );
    });

    // Helper to find assignment at day and slot
    const getAssignmentAt = (day: Day, slotId: number) => {
      return currentAssignments.find((a) => a.day === day && a.startSlot === slotId);
    };

    const getCombinedClassNames = (day: Day, slotId: number, assignment: Assignment) => {
      const matches = currentAssignments.filter(
        (a) =>
          a.day === day &&
          a.startSlot === slotId &&
          (assignment.sharedGroupId ? a.sharedGroupId === assignment.sharedGroupId : a.id === assignment.id)
      );
      const classIds = Array.from(
        new Set(
          matches
            .map((m) => (m.targetType === 'class' ? m.targetId : m.classId))
            .filter(Boolean) as string[]
        )
      );
      if (classIds.length === 0 && assignment.sharedClassIds?.length) {
        classIds.push(...assignment.sharedClassIds);
      }
      return classIds
        .map((cid) => classes.find((c) => c.id === cid)?.name)
        .filter(Boolean)
        .join(', ');
    };

    const isSlotCoveredByPreviousLab = (day: Day, slotId: number) => {
      if (slotId === 0) return false;
      const prev = currentAssignments.find(
        (a) => a.day === day && a.startSlot === slotId - 1 && a.duration === 2
      );
      return !!prev;
    };

    // Extract subjects and faculty involved in this schedule (including 4-batch, Multi-Subject, and Advanced Lab)
    const usedSubjectIdSet = new Set<string>();
    currentAssignments.forEach((a) => {
      if (a.subjectId) usedSubjectIdSet.add(a.subjectId);
      if (a.labBatches) {
        a.labBatches.forEach((b) => {
          if (b.subjectId) usedSubjectIdSet.add(b.subjectId);
        });
      }
      if (a.multiSubjects) {
        a.multiSubjects.forEach((m) => {
          if (m.subjectId) usedSubjectIdSet.add(m.subjectId);
        });
      }
      if (a.advancedLabSubjects) {
        a.advancedLabSubjects.forEach((g) => {
          if (g.subjectId) usedSubjectIdSet.add(g.subjectId);
        });
      }
    });
    const usedSubjectIds = Array.from(usedSubjectIdSet);
    const activeSubjects = subjects.filter((s) => usedSubjectIds.includes(s.id));
    // If no assignments yet, show department subjects
    const displaySubjects = activeSubjects.length > 0 ? activeSubjects : subjects.slice(0, 8);

    const usedFacultyIdSet = new Set<string>();
    currentAssignments.forEach((a) => {
      if (a.facultyId) usedFacultyIdSet.add(a.facultyId);
      if (a.labBatches) {
        a.labBatches.forEach((b) => {
          if (b.facultyId) usedFacultyIdSet.add(b.facultyId);
        });
      }
      if (a.multiSubjects) {
        a.multiSubjects.forEach((m) => {
          if (m.facultyId) usedFacultyIdSet.add(m.facultyId);
        });
      }
      if (a.advancedLabSubjects) {
        a.advancedLabSubjects.forEach((g) => {
          g.batches?.forEach((b) => {
            if (b.facultyId) usedFacultyIdSet.add(b.facultyId);
          });
        });
      }
    });
    const usedFacultyIds = Array.from(usedFacultyIdSet);
    const activeFaculty = facultyList.filter((f) => usedFacultyIds.includes(f.id));
    const displayFaculty = activeFaculty.length > 0 ? activeFaculty : facultyList.slice(0, 8);

    // Faculty hours map for the current schedule (deduplicating sharedGroupId)
    const facultyScheduleHours = new Map<string, number>();
    const seenFacSharedKeys = new Set<string>();
    currentAssignments.forEach((a) => {
      if (a.isRecess) return;
      const facIdsInAssignment = new Set<string>();
      if (a.facultyId) facIdsInAssignment.add(a.facultyId);
      if (a.labBatches) {
        a.labBatches.forEach((b) => {
          if (b.facultyId) facIdsInAssignment.add(b.facultyId);
        });
      }
      if (a.multiSubjects) {
        a.multiSubjects.forEach((m) => {
          if (m.facultyId) facIdsInAssignment.add(m.facultyId);
        });
      }
      if (a.advancedLabSubjects) {
        a.advancedLabSubjects.forEach((g) => {
          g.batches?.forEach((b) => {
            if (b.facultyId) facIdsInAssignment.add(b.facultyId);
          });
        });
      }
      facIdsInAssignment.forEach((fid) => {
        if (a.sharedGroupId) {
          const dedupKey = `${fid}::${a.sharedGroupId}`;
          if (seenFacSharedKeys.has(dedupKey)) return;
          seenFacSharedKeys.add(dedupKey);
        }
        facultyScheduleHours.set(
          fid,
          (facultyScheduleHours.get(fid) || 0) + (a.duration || 1)
        );
      });
    });

    // Find assigned faculty for a subject
    const getFacultyForSubject = (subjId: string) => {
      const asg = currentAssignments.find((a) => a.subjectId === subjId);
      if (asg) {
        const msMatch = asg.multiSubjects?.find((m) => m.subjectId === subjId);
        const f = facultyList.find((fac) => fac.id === (msMatch?.facultyId || asg.facultyId));
        return f ? getFacultyInitials(f) : '—';
      }
      const msAsg = currentAssignments.find((a) => a.multiSubjects?.some((m) => m.subjectId === subjId));
      if (msAsg) {
        const msMatch = msAsg.multiSubjects?.find((m) => m.subjectId === subjId);
        const f = facultyList.find((fac) => fac.id === msMatch?.facultyId);
        return f ? getFacultyInitials(f) : '—';
      }
      const advAsg = currentAssignments.find((a) => a.advancedLabSubjects?.some((g) => g.subjectId === subjId));
      if (advAsg) {
        const advGrp = advAsg.advancedLabSubjects?.find((g) => g.subjectId === subjId);
        const advFac = advGrp?.batches?.find((b) => b.facultyId)?.facultyId;
        const f = facultyList.find((fac) => fac.id === advFac);
        return f ? getFacultyInitials(f) : '—';
      }
      const mapped = facultyList.find((f) => f.subjectIds?.includes(subjId));
      return mapped ? getFacultyInitials(mapped) : '—';
    };

    // Deduplicated weekly totals (for shared slots across classes)
    const seenTotalGroups = new Set<string>();
    const uniqueAssignments = currentAssignments.filter((a) => {
      if (!a.sharedGroupId) return true;
      if (seenTotalGroups.has(a.sharedGroupId)) return false;
      seenTotalGroups.add(a.sharedGroupId);
      return true;
    });
    const totalWeeklyHours = uniqueAssignments.reduce((acc, curr) => acc + (curr.duration || 1), 0);
    const totalLabBlocks = uniqueAssignments.filter((a) => isLabAssignment(a, subjects)).length;
    const totalLectures = uniqueAssignments.filter((a) => !isLabAssignment(a, subjects) && !a.isRecess).length;

    return (
      <div
        ref={ref}
        className="bg-white text-slate-900 p-5 sm:p-6 rounded-xl border border-slate-300 shadow-md font-sans text-xs print:p-4 print:border-none print:shadow-none w-full max-w-[1200px] mx-auto box-border break-inside-avoid"
      >
        {/* ── grid section: captured as Page 1 in 2-page PDF export ── */}
        <div data-section="grid">
        {/* Official Institutional Header */}
        <div className="border-b-2 border-slate-900 pb-2.5 mb-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center font-bold shrink-0">
              <Image src="/image.png" alt="Logo" width={48} height={48} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold tracking-wider uppercase text-slate-900 leading-tight truncate">
                {INSTITUTION_INFO.collegeName}
              </h1>
              <p className="text-xs font-semibold text-slate-700 truncate">{INSTITUTION_INFO.department}</p>
              <div className="flex items-center gap-2.5 text-[10px] text-slate-500 font-mono mt-0.5">
                <span>ACADEMIC SESSION: {activeSession}</span>
                {timetableVersion && (
                  <>
                    <span>•</span>
                    <span className="font-bold text-slate-700">VERSION: {timetableVersion}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0 max-w-[45%] pr-2">
            <span className="inline-block bg-slate-900 text-white text-[10px] font-bold px-2.5 py-0.5 rounded tracking-wider uppercase mb-1">
              {entityType}
            </span>
            <div className="text-sm font-bold text-slate-900 leading-snug">{title}</div>
            <div className="text-[11px] text-slate-600 font-medium leading-snug">{subtitle}</div>
          </div>
        </div>

        {/* Timetable 8x6 Grid Table */}
        <div className="border-2 border-slate-900 rounded-lg overflow-hidden mb-3 bg-white">
          <table className="w-full table-fixed border-collapse text-center">
            <colgroup>
              <col style={{ width: '8%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '10.5%' }} />
            </colgroup>
            <thead>
              <tr className="bg-slate-100 border-b-2 border-slate-900 text-[11px] font-bold text-slate-800">
                <th className="p-1.5 border-r-2 border-slate-900 font-extrabold uppercase text-[10px]">
                  DAY \ TIME
                </th>
                <th className="p-1.5 border-r-2 border-slate-900 font-extrabold uppercase text-[10px] text-slate-700">
                  LEGEND
                </th>
                {TIME_SLOTS.map((slot) => (
                  <th key={slot.id} className="p-1 border-r border-slate-300 last:border-r-0">
                    <div className="font-mono font-bold text-[10.5px] text-slate-900 leading-tight">
                      {slot.shortLabel}
                    </div>
                    <div className="text-[8.5px] text-slate-500 font-normal leading-tight mt-0.5">
                      {slot.start} - {slot.end}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day) => (
                <tr key={day} className="border-b border-slate-300 last:border-b-0 min-h-[50px]">
                  {/* Day Column */}
                  <td className="p-1.5 bg-slate-50 border-r-2 border-slate-900 font-bold font-mono text-xs uppercase text-slate-900">
                    {day}
                  </td>
                  <td className="p-1 text-center bg-slate-50 border-r-2 border-slate-900 font-bold font-mono text-[9px] uppercase text-slate-800 leading-tight">
                    <div className="text-slate-900 font-extrabold">Subj.</div>
                    <div className="text-indigo-900 font-bold">Fac.</div>
                    <div className="text-slate-600 font-medium">Room</div>
                    {mode !== 'ug' && <div className="text-amber-800 font-bold">Class</div>}
                  </td>

                  {/* 8 Slots */}
                  {TIME_SLOTS.map((slot) => {
                    const assignment = getAssignmentAt(day, slot.id);
                    const isCovered = isSlotCoveredByPreviousLab(day, slot.id);

                    if (isCovered) return null;

                    if (assignment) {
                      // Recess Slot in Lightgreen background with Black text
                      if (assignment.isRecess) {
                        return (
                          <td
                            key={`${day}-${slot.id}`}
                            colSpan={1}
                            title={`Institutional Recess (${TIME_SLOTS[slot.id]?.start} - ${TIME_SLOTS[slot.id]?.end})`}
                            className="p-1 border-r border-slate-300 last:border-r-0 align-middle text-black"
                            style={{ backgroundColor: '#dcfce7', color: '#000000' }}
                          >
                            <div className="flex flex-col items-center justify-center gap-0.5 font-mono py-1 text-center">
                              <span className="text-[11px] font-black text-black tracking-wider uppercase leading-none">
                                RECESS
                              </span>
                              <span className="text-[8px] font-bold text-black uppercase tracking-tight px-1 py-0.2 rounded bg-green-200/90 border border-green-400 leading-none">
                                Break
                              </span>
                            </div>
                          </td>
                        );
                      }

                      const isLab = isLabAssignment(assignment, subjects);
                      const isAdvLab = isLab && assignment.advancedLabSubjects && assignment.advancedLabSubjects.length > 0;
                      const isBatchLab = isLab && assignment.labBatches && assignment.labBatches.length > 0;
                      const combinedClassNames = getCombinedClassNames(day, slot.id, assignment);
                      const attendingClass = classes.find(
                        (c) => c.id === (assignment.targetType === 'class' ? assignment.targetId : assignment.classId)
                      );

                      if (isAdvLab && assignment.advancedLabSubjects) {
                        const advGroups = assignment.advancedLabSubjects;
                        const headerSubj = advGroups
                          .map((g) => {
                            const s = subjects.find((item) => item.id === g.subjectId);
                            return s ? (s.abbreviation || getSubjectInitials(s)) : 'LAB';
                          })
                          .join(' / ');
                        const batchText = advGroups
                          .map((g, idx) => {
                            const s = subjects.find((item) => item.id === g.subjectId);
                            const sInit = s ? (s.abbreviation || getSubjectInitials(s)) : `L${idx + 1}`;
                            const bA1 = g.batches.find((b) => b.id === 'A1');
                            const bA2 = g.batches.find((b) => b.id === 'A2');
                            const fA1 = bA1?.facultyId ? getFacultyInitials(facultyList.find((f) => f.id === bA1.facultyId)) : '—';
                            const fA2 = bA2?.facultyId ? getFacultyInitials(facultyList.find((f) => f.id === bA2.facultyId)) : '—';
                            return `${sInit}:A1[${fA1}],A2[${fA2}]`;
                          })
                          .join(' / ');
                        const labText = Array.from(
                          new Set(
                            advGroups.flatMap((g) =>
                              g.batches.map((b) => labs.find((l) => l.id === b.labId)?.name).filter(Boolean)
                            )
                          )
                        ).join(', ') || 'Lab';

                        return (
                          <td
                            key={`${day}-${slot.id}`}
                            colSpan={2}
                            title={`Advanced Lab: ${batchText} | Labs: ${labText}${combinedClassNames ? ` | Classes: ${combinedClassNames}` : ''}`}
                            className="p-1 border-r border-slate-300 last:border-r-0 align-middle bg-rose-50/85 border-rose-200 text-slate-900"
                          >
                            <div className="flex flex-col items-center justify-center gap-0.5 font-mono py-0.5 text-center">
                              <div className="flex items-center justify-center gap-1 text-[10px] font-black text-slate-900 leading-none">
                                <span className="text-rose-950 font-black">LAB - {headerSubj}</span>
                                <span className="text-[7px] uppercase px-1 py-0.2 rounded bg-rose-200 text-rose-950 font-extrabold border border-rose-300/80">
                                  Adv
                                </span>
                              </div>
                              <div className="text-[8px] font-bold text-indigo-950 leading-tight py-0.5">
                                {batchText}
                              </div>
                              <div className="text-[8px] text-slate-700 font-semibold leading-tight px-1">
                                {labText}
                              </div>
                              {mode !== 'ug' && (combinedClassNames || attendingClass?.name) && (
                                <div className="text-[8.5px] text-slate-900 font-bold bg-amber-100 px-1 py-0.2 rounded border border-amber-300 leading-none mt-0.5">
                                  {combinedClassNames || attendingClass?.name}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      }

                      if (isBatchLab && assignment.labBatches) {
                        const bA1 = assignment.labBatches.find((b) => b.id === 'A1');
                        const bA2 = assignment.labBatches.find((b) => b.id === 'A2');
                        const bA3 = assignment.labBatches.find((b) => b.id === 'A3');
                        const bA4 = assignment.labBatches.find((b) => b.id === 'A4');

                        const sA1 = subjects.find((s) => s.id === bA1?.subjectId);
                        const sA2 = subjects.find((s) => s.id === bA2?.subjectId);
                        const sA3 = subjects.find((s) => s.id === bA3?.subjectId);
                        const sA4 = subjects.find((s) => s.id === bA4?.subjectId);

                        const initA1 = sA1 ? (sA1.abbreviation || getSubjectInitials(sA1)) : 'LAB';
                        const initA2 = sA2 ? (sA2.abbreviation || getSubjectInitials(sA2)) : initA1;
                        const initA3 = sA3 ? (sA3.abbreviation || getSubjectInitials(sA3)) : initA1;
                        const initA4 = sA4 ? (sA4.abbreviation || getSubjectInitials(sA4)) : initA1;

                        const g1Subj = Array.from(new Set([initA1, initA2].filter(Boolean))).join('/');
                        const g2Subj = Array.from(new Set([initA3, initA4].filter(Boolean))).join('/');
                        const headerSubj = g1Subj === g2Subj ? g1Subj : `${g1Subj} / ${g2Subj}`;

                        const facA1 = bA1?.facultyId ? getFacultyInitials(facultyList.find((f) => f.id === bA1.facultyId)) : '—';
                        const facA2 = bA2?.facultyId ? getFacultyInitials(facultyList.find((f) => f.id === bA2.facultyId)) : '—';
                        const facA3 = bA3?.facultyId ? getFacultyInitials(facultyList.find((f) => f.id === bA3.facultyId)) : '—';
                        const facA4 = bA4?.facultyId ? getFacultyInitials(facultyList.find((f) => f.id === bA4.facultyId)) : '—';

                        const getCleanLabName = (labId?: string) => {
                          if (labId) {
                            const l = labs.find((item) => item.id === labId);
                            if (l) return l.name;
                          }
                          return 'Lab';
                        };

                        const labA1 = getCleanLabName(bA1?.labId);
                        const labA2 = getCleanLabName(bA2?.labId);
                        const labA3 = getCleanLabName(bA3?.labId);
                        const labA4 = getCleanLabName(bA4?.labId);
                        const g1Labs = Array.from(new Set([labA1, labA2])).join(', ');
                        const g2Labs = Array.from(new Set([labA3, labA4])).join(', ');

                        return (
                          <td
                            key={`${day}-${slot.id}`}
                            colSpan={2}
                            title={`4-Batch Practical: A1[${facA1}], A2[${facA2}], A3[${facA3}], A4[${facA4}] | Labs: ${labA1}, ${labA2}, ${labA3}, ${labA4}${attendingClass ? ` | Class: ${attendingClass.name}` : ''}`}
                            className="p-1 border-r border-slate-300 last:border-r-0 align-middle bg-rose-50/85 border-rose-200 text-slate-900"
                          >
                            <div className="flex flex-col items-center justify-center gap-0.5 font-mono py-0.5 text-center">
                              {/* Subject Title */}
                              <div className="flex items-center justify-center gap-1 text-[10px] font-black text-slate-900 leading-none">
                                <span className="text-rose-950 font-black">LAB - {headerSubj}</span>
                                <span className="text-[7px] uppercase px-1 py-0.2 rounded bg-rose-200 text-rose-950 font-extrabold border border-rose-300/80">
                                  4B
                                </span>
                              </div>

                              {/* Batches & Faculty */}
                              <div className="text-[8.5px] font-bold text-indigo-950 leading-none py-0.5">
                                A1[{facA1}], A2[{facA2}] <span className="text-slate-400 font-normal">/</span> A3[{facA3}], A4[{facA4}]
                              </div>

                              {/* Full Labs */}
                              <div className="text-[8px] text-slate-700 font-semibold leading-tight px-1">
                                {g1Labs} <span className="text-slate-400 font-normal">/</span> {g2Labs}
                              </div>

                              {/* Attending class if not UG mode */}
                              {mode !== 'ug' && attendingClass?.name && (
                                <div className="text-[8.5px] text-slate-900 font-bold bg-amber-100 px-1 py-0.2 rounded border border-amber-300 leading-none mt-0.5">
                                  {attendingClass.name}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      }

                      const isMultiSubject =
                        !isLab && assignment.multiSubjects && assignment.multiSubjects.length > 0;

                      if (isMultiSubject && assignment.multiSubjects) {
                        const msEntries = assignment.multiSubjects.map((m) => {
                          const sObj = subjects.find((s) => s.id === m.subjectId);
                          const fObj = m.facultyId ? facultyList.find((f) => f.id === m.facultyId) : undefined;
                          const rObj = m.roomId ? rooms.find((r) => r.id === m.roomId) : undefined;
                          return {
                            abbr: sObj ? (sObj.abbreviation || getSubjectInitials(sObj)) : 'SUB',
                            name: sObj?.name || 'Subject',
                            code: sObj?.code || '',
                            facInit: fObj ? getFacultyInitials(fObj) : '',
                            roomName: rObj?.name || '',
                          };
                        });

                        const combinedSubj = msEntries.map((e) => e.abbr).join(' / ');
                        const combinedFacs = Array.from(
                          new Set(msEntries.map((e) => e.facInit).filter(Boolean))
                        ).join(', ');
                        const combinedRooms = Array.from(
                          new Set(msEntries.map((e) => e.roomName).filter(Boolean))
                        ).join(', ');

                        return (
                          <td
                            key={`${day}-${slot.id}`}
                            colSpan={1}
                            title={`Multi-Subject (1 Hr): ${msEntries.map((e) => `${e.name}${e.facInit ? ` [${e.facInit}]` : ''}${e.roomName ? ` (${e.roomName})` : ''}`).join(' | ')}`}
                            className="p-1 border-r border-slate-300 last:border-r-0 align-middle bg-violet-50/85 border-violet-200 text-slate-900"
                          >
                            <div className="flex flex-col items-center justify-center gap-0.5 font-mono py-0.5 text-center">
                              <div className="flex items-center justify-center gap-1 text-[10px] font-black text-violet-950 leading-tight flex-wrap">
                                <span>{combinedSubj}</span>
                              </div>
                              {combinedFacs && (
                                <span className="inline-flex items-center justify-center px-1.5 py-0.2 rounded bg-white text-indigo-950 font-bold border border-slate-300 text-[8px] leading-tight">
                                  {combinedFacs}
                                </span>
                              )}
                              {combinedRooms && (
                                <span className="text-slate-700 font-bold leading-tight text-[8px]">
                                  {combinedRooms}
                                </span>
                              )}
                              {mode !== 'ug' && (combinedClassNames || attendingClass?.name) && (
                                <div className="text-[8px] text-slate-900 font-bold bg-amber-100 px-1 py-0.2 rounded border border-amber-300 leading-none">
                                  {combinedClassNames || attendingClass?.name}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      }

                      const fac = facultyList.find((f) => f.id === assignment.facultyId);
                      const subj = subjects.find((s) => s.id === assignment.subjectId);
                      const room = rooms.find((r) => r.id === assignment.roomId);
                      const lab = labs.find((l) => l.id === assignment.labId);

                      const subjectInitials = subj ? (subj.abbreviation || getSubjectInitials(subj)) : (fac ? getFacultyInitials(fac) : '—');
                      const facultyInitials = assignment.facultyId && fac ? getFacultyInitials(fac) : '';
                      const venueDisplay = isLab
                        ? (lab?.name || 'Lab')
                        : !assignment.facultyId && !room && !lab
                        ? ''
                        : (room?.name || lab?.name || 'Room');
                      const isTwoHrCell = assignment.duration === 2;

                      return (
                        <td
                          key={`${day}-${slot.id}`}
                          colSpan={isTwoHrCell ? 2 : 1}
                          title={`${subj?.name} (${subj?.code}) | Faculty: ${fac?.name || 'No Faculty'} | Venue: ${venueDisplay}${combinedClassNames ? ` | Class: ${combinedClassNames}` : ''}`}
                          className={cn(
                            'p-1 border-r border-slate-300 last:border-r-0 align-middle',
                            isLab
                              ? 'bg-rose-50/85 border-rose-200 text-slate-900'
                              : 'bg-indigo-50/75 border-indigo-100 text-slate-900'
                          )}
                        >
                          <div className="flex flex-col items-center justify-center gap-1 font-mono py-1">
                            {/* Subject Initials + 2h tag */}
                            <div className="flex items-center justify-center gap-1 text-[11px] font-black text-slate-900 leading-none">
                              <span>{subjectInitials}</span>
                              {mode === 'ug' && subj?.code && (
                                <span className="text-[8px] text-slate-500 font-medium leading-none">
                                  {subj.code}
                                </span>
                              )}
                              {isTwoHrCell && (
                                <span
                                  className={cn(
                                    'text-[7.5px] uppercase px-1 py-0.5 rounded font-extrabold border leading-none',
                                    isLab
                                      ? 'bg-rose-200 text-rose-950 border-rose-300/80'
                                      : 'bg-indigo-200 text-indigo-950 border-indigo-300/80'
                                  )}
                                >
                                  {isLab ? '2h Lab' : '2h Lec'}
                                </span>
                              )}
                            </div>

                            {/* Faculty Initials Badge (when assigned) + Full Room Name */}
                            <div className="flex items-center justify-center flex-col gap-0.5 text-[9px] text-slate-800 font-mono leading-tight px-0.5 flex-wrap">
                              {facultyInitials && (
                                <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-white text-indigo-950 font-bold border border-slate-300 shadow-2xs text-[8.5px] leading-none shrink-0">
                                  {facultyInitials}
                                </span>
                              )}
                              {venueDisplay && (
                                <span className="text-slate-800 font-bold leading-tight break-words text-center text-[9px]">{venueDisplay}</span>
                              )}
                            </div>

                            {/* Attending class(es) if not UG mode */}
                            {mode !== 'ug' && (combinedClassNames || attendingClass?.name) && (
                              <div className="text-[8.5px] text-slate-900 font-bold bg-amber-100 px-1 py-0.5 rounded border border-amber-300 leading-none shadow-2xs">
                                {combinedClassNames || attendingClass?.name}
                              </div>
                            )}
                          </div>
                        </td>
                      );
                    }

                    return (
                      <td
                        key={`${day}-${slot.id}`}
                        colSpan={1}
                        className="p-1 border-r border-slate-300 last:border-r-0 text-slate-300 text-[10px] font-mono select-none"
                      >
                        —
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>{/* end data-section="grid" */}

        {/* ── labels section: captured as Page 2 in 2-page PDF export ── */}
        {/* Reference Sections & Dynamic Institutional Matrices */}
        <div data-section="labels" className="space-y-3 mb-3">
          {/* Main 2-Column: Subject Matrix & Faculty Reference */}
          <div className="border-2 border-slate-900 rounded-lg overflow-hidden bg-slate-50/70">
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-300">
              {/* Left Column: Subject Reference Matrix Table */}
              <div className="p-2.5">
                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-300">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900 uppercase tracking-wider text-[10px]">
                    <BookOpen className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Subject Reference Matrix</span>
                  </div>
                  <span className="text-[9px] font-mono text-slate-500">
                    {displaySubjects.length} Courses
                  </span>
                </div>

                <table className="w-full text-[9px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 text-slate-600 font-bold uppercase text-[8px]">
                      <th className="pb-1 w-12 font-mono">Abbr</th>
                      <th className="pb-1 w-16 font-mono">Code</th>
                      <th className="pb-1">Subject Title</th>
                      <th className="pb-1 w-16 text-center">Type</th>
                      <th className="pb-1 w-10 text-center font-mono">Fac</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {displaySubjects.map((s) => {
                      const isLab = s.type === 'lab' || s.name.toLowerCase().includes('lab');
                      const facInitial = getFacultyForSubject(s.id);
                      const displayAbbr = s.abbreviation || getSubjectInitials(s);
                      return (
                        <tr key={s.id} className="py-0.5">
                          <td className="py-1 font-mono font-black text-slate-900">
                            [{displayAbbr}]
                          </td>
                          <td className="py-1 font-mono font-semibold text-slate-600">
                            {s.code}
                          </td>
                          <td className="py-1 font-semibold text-slate-800 truncate max-w-[150px]">
                            {s.name}
                          </td>
                          <td className="py-1 text-center">
                            <span
                              className={cn(
                                'px-1 py-0.2 rounded text-[7.5px] font-mono font-bold uppercase',
                                isLab ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-slate-200 text-slate-700'
                              )}
                            >
                              {isLab ? 'Lab 2h' : 'Lecture'} · {s.credits ?? (isLab ? 2 : 3)}Cr
                            </span>
                          </td>
                          <td className="py-1 text-center font-mono font-bold text-indigo-900">
                            {facInitial}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Right Column: Faculty Reference & Short Form Directory Table */}
              <div className="p-2.5">
                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-300">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900 uppercase tracking-wider text-[10px]">
                    <UserCheck className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Faculty Reference & Short Form Key</span>
                  </div>
                  <span className="text-[9px] font-mono text-slate-500">
                    {displayFaculty.length} Faculty Members
                  </span>
                </div>

                <table className="w-full text-[9px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 text-slate-600 font-bold uppercase text-[8px]">
                      <th className="pb-1 w-12 font-mono">Abbr</th>
                      <th className="pb-1">Faculty Name</th>
                      <th className="pb-1">Designation</th>
                      <th className="pb-1 w-14 text-right font-mono">Schedule</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {displayFaculty.map((f) => {
                      const initials = getFacultyInitials(f);
                      const scheduleLoad = facultyScheduleHours.get(f.id) || 0;
                      return (
                        <tr key={f.id} className="py-0.5">
                          <td className="py-1 font-mono font-black text-indigo-900">
                            [{initials}]
                          </td>
                          <td className="py-1 font-bold text-slate-900 truncate max-w-[140px]">
                            {f.name}
                          </td>
                          <td className="py-1 text-slate-600 text-[8.5px] truncate max-w-[120px]">
                            {f.designation}
                          </td>
                          <td className="py-1 text-right font-mono font-bold">
                            {scheduleLoad > 0 ? (
                              <span className="bg-indigo-100 text-indigo-800 px-1 py-0.2 rounded text-[8px]">
                                {scheduleLoad} hrs
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal text-[8px]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 3 New Dedicated Institutional Reference Tables (Class Teacher, Timetable Incharge, HOD) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* 1. Class Teacher Table (Shown on UG timetables or Faculty's personal timetable if assigned) */}
            <div className="border-2 border-slate-900 rounded-lg p-2 bg-slate-50/70 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-1 mb-1.5 border-b border-slate-300">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900 uppercase tracking-wider text-[9.5px]">
                    <UserCheck className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Class Teacher Allocation</span>
                  </div>
                  <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-indigo-100 text-indigo-800 font-bold">
                    {mode === 'ug' ? 'UG Class' : 'Faculty Role'}
                  </span>
                </div>

                {mode === 'ug' ? (() => {
                  const currentClass = classes.find((c) => c.id === targetId) || classes[0];
                  const classTeacher = facultyList.find((f) => f.id === currentClass?.classTeacherId);
                  return classTeacher ? (
                    <table className="w-full text-[8.5px] text-left border-collapse">
                      <tbody>
                        <tr className="border-b border-slate-200">
                          <td className="py-1 text-slate-500 font-semibold w-20">Class:</td>
                          <td className="py-1 font-bold text-slate-900">{currentClass?.name}</td>
                        </tr>
                        <tr className="border-b border-slate-200">
                          <td className="py-1 text-slate-500 font-semibold">Teacher:</td>
                          <td className="py-1 font-bold text-indigo-950 flex items-center gap-1">
                            <span className="font-mono bg-indigo-100 text-indigo-900 px-1 rounded text-[8px]">
                              [{getFacultyInitials(classTeacher)}]
                            </span>
                            <span>{classTeacher.name}</span>
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 text-slate-500 font-semibold">Designation:</td>
                          <td className="py-1 text-slate-700">{classTeacher.designation}</td>
                        </tr>
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-center py-2 text-slate-400 text-[9px] italic">
                      No Class Teacher designated for this class.
                    </div>
                  );
                })() : (() => {
                  const facultyClassTeacherOf = classes.filter((c) => c.classTeacherId === targetId);
                  return facultyClassTeacherOf.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-[8px] font-bold uppercase text-slate-500">Incharge Of Class(es):</div>
                      <table className="w-full text-[8.5px] text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-300 text-slate-600 font-bold uppercase text-[7.5px]">
                            <th className="pb-0.5">Class Name</th>
                            <th className="pb-0.5 text-center">Sem</th>
                            <th className="pb-0.5 text-right">Strength</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {facultyClassTeacherOf.map((c) => (
                            <tr key={c.id}>
                              <td className="py-0.5 font-bold text-slate-900">{c.name}</td>
                              <td className="py-0.5 text-center font-mono">Sem {c.semester}</td>
                              <td className="py-0.5 text-right font-mono">{c.studentCount || 60}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="text-center py-2 text-slate-400 text-[9px] italic">
                      {mode === 'faculty' ? 'No Class Teacher responsibility assigned.' : 'Applies to UG timetables.'}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* 2. Timetable Incharge Table */}
            <div className="border-2 border-slate-900 rounded-lg p-2 bg-slate-50/70 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-1 mb-1.5 border-b border-slate-300">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900 uppercase tracking-wider text-[9.5px]">
                    <BookOpen className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Timetable Incharge</span>
                  </div>
                  <span className="text-[8px] font-mono text-slate-500">
                    {facultyList.filter((f) => f.roles?.includes('Timetable Incharge')).length} Members
                  </span>
                </div>

                {(() => {
                  const incharges = facultyList.filter((f) => f.roles?.includes('Timetable Incharge'));
                  return incharges.length > 0 ? (
                    <table className="w-full text-[8.5px] text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-300 text-slate-600 font-bold uppercase text-[7.5px]">
                          <th className="pb-0.5 w-8 font-mono">Abbr</th>
                          <th className="pb-0.5">Faculty Name</th>
                          <th className="pb-0.5 text-right">Designation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {incharges.map((f) => (
                          <tr key={f.id}>
                            <td className="py-0.5 font-mono font-black text-indigo-900">
                              [{getFacultyInitials(f)}]
                            </td>
                            <td className="py-0.5 font-bold text-slate-900 truncate max-w-[100px]">{f.name}</td>
                            <td className="py-0.5 text-right text-slate-600 truncate max-w-[90px]">{f.designation}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-center py-2 text-slate-400 text-[9px] italic">
                      No Timetable Incharge assigned.
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* 3. Head of Department (HOD) Table */}
            <div className="border-2 border-slate-900 rounded-lg p-2 bg-slate-50/70 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-1 mb-1.5 border-b border-slate-300">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900 uppercase tracking-wider text-[9.5px]">
                    <Building2 className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Head of Department (HOD)</span>
                  </div>
                  <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-rose-100 text-rose-800 font-bold">
                    Executive
                  </span>
                </div>

                {(() => {
                  const hod = facultyList.find((f) => f.roles?.includes('Head of Department (HOD)')) ||
                    facultyList.find((f) => f.designation.toLowerCase().includes('hod'));
                  return hod ? (
                    <table className="w-full text-[8.5px] text-left border-collapse">
                      <tbody>
                        <tr className="border-b border-slate-200">
                          <td className="py-1 text-slate-500 font-semibold w-16">HOD:</td>
                          <td className="py-1 font-bold text-slate-900 flex items-center gap-1">
                            <span className="font-mono bg-rose-100 text-rose-900 px-1 rounded text-[8px] font-bold">
                              [{getFacultyInitials(hod)}]
                            </span>
                            <span>{hod.name}</span>
                          </td>
                        </tr>
                        <tr className="border-b border-slate-200">
                          <td className="py-1 text-slate-500 font-semibold">Designation:</td>
                          <td className="py-1 text-slate-700">{hod.designation}</td>
                        </tr>
                        <tr>
                          <td className="py-1 text-slate-500 font-semibold">Contact:</td>
                          <td className="py-1 font-mono text-slate-600 text-[8px] truncate max-w-[130px]">{hod.contactNumber || '—'}</td>
                        </tr>
                      </tbody>
                    </table>
                  ) : (
                    <div className="text-center py-2 text-slate-400 text-[9px] italic">
                      {INSTITUTION_INFO.hodName || 'HOD not assigned'}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Workload & Summary Metrics Footer Bar */}
          <div className="bg-slate-100 border border-slate-300 rounded-lg px-3 py-1.5 flex flex-wrap items-center justify-between text-[9px] font-mono text-slate-700 gap-2">
            <div className="flex items-center gap-4">
              <span>
                Total Weekly Load: <strong className="text-slate-900">{totalWeeklyHours} hrs</strong>
              </span>
              <span>•</span>
              <span>Lectures: <strong>{totalLectures} ({totalLectures}h)</strong></span>
              <span>•</span>
              <span>Lab Blocks: <strong>{totalLabBlocks} ({totalLabBlocks * 2}h)</strong></span>
            </div>
            <div className="text-slate-500 text-[8.5px]">
              Yeshwantrao Chavan College of Engineering • Effective {INSTITUTION_INFO.effectiveDate}
            </div>
          </div>
        </div>{/* end data-section="labels" */}

        {/* Watermark Footer */}
        {/*} <div className="pt-3 text-center text-[8.5px] text-slate-400 font-mono select-none border-t border-slate-200 mt-2">
          Timetable Allocator • Created by Muchkundraje Thote
        </div>*/}
      </div>
    );
  }
);

PrintPreviewSheet.displayName = 'PrintPreviewSheet';
