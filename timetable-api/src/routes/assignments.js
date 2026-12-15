'use strict';

const express = require('express');
const { body } = require('express-validator');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const validate = require('../middleware/validate');

const router = express.Router();

// ─── Helper: row → camelCase ────────────────────────────────────────
function toAssignment(row) {
  return {
    id:          row.id,
    day:         row.day,
    startSlot:   row.start_slot,
    duration:    row.duration,
    targetType:  row.target_type,
    targetId:    row.target_id,
    classId:     row.class_id,
    facultyId:   row.faculty_id || '',
    subjectId:   row.subject_id || '',
    roomId:      row.room_id,
    labId:         row.lab_id,
    labBatches:          row.lab_batches || [],
    multiSubjects:       row.multi_subjects || [],
    advancedLabSubjects: row.advanced_lab_subjects || [],
    sharedGroupId:       row.shared_group_id || undefined,
    sharedClassIds:      row.shared_class_ids || [],
    isRecess:            Boolean(row.is_recess),
  };
}

// ─── Overlap & Lab Batch Helpers ────────────────────────────────────
// max(startA, startB) < min(startA+durA, startB+durB)
function overlaps(startA, durA, startB, durB) {
  return Math.max(startA, startB) < Math.min(startA + durA, startB + durB);
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }
  return [];
}

function assignmentIncludesFaculty(row, facId) {
  if (!facId || row.is_recess) return false;
  if (row.faculty_id === facId) return true;
  if (parseJsonArray(row.lab_batches).some((b) => b && b.facultyId === facId)) return true;
  if (parseJsonArray(row.multi_subjects).some((m) => m && m.facultyId === facId)) return true;
  return parseJsonArray(row.advanced_lab_subjects).some(
    (g) => g && Array.isArray(g.batches) && g.batches.some((b) => b && b.facultyId === facId)
  );
}

function assignmentIncludesLab(row, targetLabId) {
  if (!targetLabId || row.is_recess) return false;
  if (row.target_type === 'lab' && row.target_id === targetLabId) return true;
  if (row.lab_id === targetLabId) return true;
  if (parseJsonArray(row.lab_batches).some((b) => b && b.labId === targetLabId)) return true;
  return parseJsonArray(row.advanced_lab_subjects).some(
    (g) => g && Array.isArray(g.batches) && g.batches.some((b) => b && b.labId === targetLabId)
  );
}

function assignmentIncludesRoom(row, targetRoomId) {
  if (!targetRoomId || row.is_recess) return false;
  if (row.target_type === 'room' && row.target_id === targetRoomId) return true;
  if (row.room_id === targetRoomId) return true;
  return parseJsonArray(row.multi_subjects).some((m) => m && m.roomId === targetRoomId);
}

// ─── Validators ─────────────────────────────────────────────────────
const assignmentValidators = [
  body('day').isIn(['Mon','Tue','Wed','Thu','Fri','Sat']).withMessage('day must be Mon|Tue|Wed|Thu|Fri|Sat'),
  body('startSlot').isInt({ min: 0, max: 7 }).withMessage('startSlot must be 0-7'),
  body('duration').isIn([1, 2]).withMessage('duration must be 1 or 2'),
  body('targetType').isIn(['class','lab','room']).withMessage('targetType must be class|lab|room'),
  body('targetId').trim().notEmpty().withMessage('targetId is required'),
  body('facultyId').optional({ nullable: true }).trim(),
  body('subjectId').optional({ nullable: true }).trim(),
  body('isRecess').optional().isBoolean(),
  body('roomId').optional({ nullable: true }).trim(),
  body('labId').optional({ nullable: true }).trim(),
  body('classId').optional({ nullable: true }).trim(),
  body('labBatches').optional().isArray({ max: 4 }).withMessage('labBatches cannot exceed 4 batches'),
  body('multiSubjects').optional().isArray({ max: 4 }).withMessage('multiSubjects cannot exceed 4 subjects'),
  body('advancedLabSubjects').optional().isArray({ max: 4 }).withMessage('advancedLabSubjects cannot exceed 4 lab subjects'),
  body('sharedGroupId').optional({ nullable: true }).trim(),
  body('sharedClassIds').optional().isArray().withMessage('sharedClassIds must be an array'),
];

// ─── GET /api/assignments ────────────────────────────────────────────
router.get('/', async (req, res, next) => {
  try {
    const result = await db.query(
      'SELECT * FROM assignments ORDER BY day, start_slot', []
    );
    res.json({ success: true, data: result.rows.map(toAssignment) });
  } catch (err) { next(err); }
});

// ─── POST /api/assignments ───────────────────────────────────────────
router.post('/', assignmentValidators, validate, async (req, res, next) => {
  try {
    const {
      day, startSlot, duration, targetType, targetId,
      classId, facultyId, subjectId, roomId, labId,
      labBatches = [], multiSubjects = [], advancedLabSubjects = [],
      sharedGroupId = null, sharedClassIds = [], isRecess = false,
    } = req.body;
    const id = `asg_${uuidv4().replace(/-/g, '').slice(0, 12)}`; // Always server-generated
    const result = await db.query(
      `INSERT INTO assignments
         (id, day, start_slot, duration, target_type, target_id, class_id,
          faculty_id, subject_id, room_id, lab_id, lab_batches, multi_subjects,
          advanced_lab_subjects, shared_group_id, shared_class_ids, is_recess)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [
        id, day, startSlot, duration, targetType, targetId,
        classId || null,
        isRecess ? null : (facultyId || null),
        isRecess ? null : (subjectId || null),
        isRecess ? null : (roomId || null),
        isRecess ? null : (labId || null),
        JSON.stringify(labBatches),
        JSON.stringify(isRecess ? [] : multiSubjects),
        JSON.stringify(isRecess ? [] : advancedLabSubjects),
        isRecess ? null : (sharedGroupId || null),
        JSON.stringify(isRecess ? [] : sharedClassIds),
        Boolean(isRecess),
      ]
    );
    res.status(201).json({ success: true, data: toAssignment(result.rows[0]) });
  } catch (err) { next(err); }
});

// ─── PUT /api/assignments/:id ────────────────────────────────────────
router.put('/:id', assignmentValidators, validate, async (req, res, next) => {
  try {
    const {
      day, startSlot, duration, targetType, targetId,
      classId, facultyId, subjectId, roomId, labId,
      labBatches = [], multiSubjects = [], advancedLabSubjects = [],
      sharedGroupId = null, sharedClassIds = [], isRecess = false,
    } = req.body;
    const result = await db.query(
      `UPDATE assignments
       SET day=$2, start_slot=$3, duration=$4, target_type=$5, target_id=$6,
           class_id=$7, faculty_id=$8, subject_id=$9, room_id=$10, lab_id=$11,
           lab_batches=$12, multi_subjects=$13, advanced_lab_subjects=$14,
           shared_group_id=$15, shared_class_ids=$16, is_recess=$17, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        req.params.id, day, startSlot, duration, targetType, targetId,
        classId || null,
        isRecess ? null : (facultyId || null),
        isRecess ? null : (subjectId || null),
        isRecess ? null : (roomId || null),
        isRecess ? null : (labId || null),
        JSON.stringify(labBatches),
        JSON.stringify(isRecess ? [] : multiSubjects),
        JSON.stringify(isRecess ? [] : advancedLabSubjects),
        isRecess ? null : (sharedGroupId || null),
        JSON.stringify(isRecess ? [] : sharedClassIds),
        Boolean(isRecess),
      ]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Assignment not found.' });
    res.json({ success: true, data: toAssignment(result.rows[0]) });
  } catch (err) { next(err); }
});

// ─── DELETE /api/assignments/:id ─────────────────────────────────────
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await db.query('DELETE FROM assignments WHERE id=$1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Assignment not found.' });
    res.json({ success: true, data: { id: req.params.id } });
  } catch (err) { next(err); }
});

// ─── DELETE /api/assignments/target/:type/:id ────────────────────────
// Must be registered BEFORE /:id so Express matches it first
router.delete('/target/:type/:targetId', async (req, res, next) => {
  try {
    const { type, targetId } = req.params;
    const result = await db.query(
      'DELETE FROM assignments WHERE target_type=$1 AND target_id=$2 RETURNING id',
      [type, targetId]
    );
    res.json({ success: true, data: { deleted: result.rowCount } });
  } catch (err) { next(err); }
});

// ─── POST /api/assignments/check-conflict ────────────────────────────
router.post('/check-conflict', async (req, res, next) => {
  try {
    const {
      id: excludeId,
      day,
      startSlot,
      duration,
      targetType,
      targetId,
      facultyId,
      subjectId,
      roomId,
      labId,
      classId,
      labBatches = [],
      multiSubjects = [],
      advancedLabSubjects = [],
      sharedGroupId = null,
    } = req.body;

    const errors   = [];
    const warnings = [];

    // 1. Boundary check
    if (duration === 2 && startSlot >= 7) {
      errors.push('A 2-hour Lab cannot be scheduled in the last slot (4:00 PM – 5:00 PM) as it extends beyond institutional working hours.');
    }

    // Fetch faculty info
    const facResult = facultyId
      ? await db.query('SELECT * FROM faculty WHERE id=$1', [facultyId])
      : { rows: [] };
    const faculty   = facResult.rows[0] || null;
    const maxWeeklyHours = faculty ? faculty.max_weekly_hours : 20;

    // Fetch subject info
    const subjResult = subjectId
      ? await db.query('SELECT * FROM subjects WHERE id=$1', [subjectId])
      : { rows: [] };
    const subject    = subjResult.rows[0] || null;

    // 2. Faculty teaching capability warning
    if (faculty && subject) {
      const fsResult = await db.query(
        'SELECT 1 FROM faculty_subjects WHERE faculty_id=$1 AND subject_id=$2',
        [facultyId, subjectId]
      );
      if (fsResult.rowCount === 0) {
        warnings.push(`${faculty.name} is not officially mapped to teach ${subject.code} (${subject.name}).`);
      }
    }

    // 3. Faculty weekly hours check (including lab_batches, multi_subjects, advanced_lab_subjects, deduplicated per shared_group_id)
    let currentHours = 0;
    if (faculty) {
      const hoursResult = await db.query(
        `SELECT COALESCE(SUM(dur), 0) AS total
         FROM (
           SELECT COALESCE(NULLIF(shared_group_id, ''), id) AS grp, MAX(duration) AS dur
           FROM assignments
           WHERE COALESCE(is_recess, false) = false
             AND (
               faculty_id=$1
               OR EXISTS (
                 SELECT 1 FROM jsonb_array_elements(COALESCE(lab_batches, '[]'::jsonb)) AS b
                 WHERE b->>'facultyId' = $1
               )
               OR EXISTS (
                 SELECT 1 FROM jsonb_array_elements(COALESCE(multi_subjects, '[]'::jsonb)) AS m
                 WHERE m->>'facultyId' = $1
               )
               OR EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements(COALESCE(advanced_lab_subjects, '[]'::jsonb)) AS g,
                      jsonb_array_elements(COALESCE(g->'batches', '[]'::jsonb)) AS ab
                 WHERE ab->>'facultyId' = $1
               )
             )
             ${excludeId ? 'AND id != $2' : ''}
           GROUP BY grp
         ) sub`,
        excludeId ? [facultyId, excludeId] : [facultyId]
      );
      currentHours = parseInt(hoursResult.rows[0].total, 10);
      const projectedHours = currentHours + duration;

      if (projectedHours > maxWeeklyHours) {
        errors.push(
          `Weekly Hours Limit Exceeded: ${faculty.name} has currently allocated ${currentHours}/${maxWeeklyHours} hrs. Adding this ${duration}-hour slot would result in ${projectedHours} hrs (exceeding maximum allowance by ${projectedHours - maxWeeklyHours} hr).`
        );
      }
    }

    // Fetch all other assignments on the same day
    const otherResult = await db.query(
      `SELECT a.*, f.name AS faculty_name, s.code AS subject_code, s.name AS subject_name
       FROM assignments a
       LEFT JOIN faculty f ON a.faculty_id = f.id
       LEFT JOIN subjects s ON a.subject_id = s.id
       WHERE a.day=$1 ${excludeId ? 'AND a.id != $2' : ''}`,
      excludeId ? [day, excludeId] : [day]
    );

    const hasLabBatches = Array.isArray(labBatches) && labBatches.length > 0;
    const hasMultiSubjects = Array.isArray(multiSubjects) && multiSubjects.length > 0;
    const hasAdvancedLabs = Array.isArray(advancedLabSubjects) && advancedLabSubjects.length > 0;

    for (const existing of otherResult.rows) {
      if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
      const doesOverlap = overlaps(startSlot, duration, existing.start_slot, existing.duration);
      if (!doesOverlap) continue;

      // 4. Faculty double-booking (skipped if batch/multi-subject/advanced-lab validates per-entry below)
      if (!hasLabBatches && !hasMultiSubjects && !hasAdvancedLabs && facultyId && assignmentIncludesFaculty(existing, facultyId)) {
        errors.push(
          `Faculty Double-Booking: ${faculty?.name || 'Selected Faculty'} is already scheduled for ${existing.subject_code || 'a session'} at ${day} (slot ${existing.start_slot}).`
        );
      }

      // 5. Target entity conflict
      if (existing.target_type === targetType && existing.target_id === targetId) {
        errors.push(
          `Target Busy: This ${targetType} already has an active session (${existing.subject_code || 'Session'} with ${existing.faculty_name || 'No Faculty'}) during this time on ${day}.`
        );
      }

      // 6. Room collision (skipped if multiSubjects validates per-entry below)
      if (!hasMultiSubjects && roomId && assignmentIncludesRoom(existing, roomId)) {
        const roomRes = await db.query('SELECT name FROM rooms WHERE id=$1', [roomId]);
        const roomName = roomRes.rows[0]?.name || roomId;
        errors.push(
          `Room Collision: ${roomName} is already occupied at this time on ${day}.`
        );
      }

      // 7. Lab collision (skipped if 4-batch or advanced-lab validates per-entry below)
      if (!hasLabBatches && !hasAdvancedLabs && labId && assignmentIncludesLab(existing, labId)) {
        const labRes = await db.query('SELECT name FROM labs WHERE id=$1', [labId]);
        const labName = labRes.rows[0]?.name || labId;
        errors.push(
          `Lab Collision: ${labName} is already reserved at this time on ${day}.`
        );
      }
    }

    // 8. 4-Batch Practical validation
    if (hasLabBatches) {
      const batchFacultyIds = labBatches.map((b) => b.facultyId).filter(Boolean);
      const batchLabIds     = labBatches.map((b) => b.labId).filter(Boolean);

      // Duplicate faculty across batches
      const dupFaculty = batchFacultyIds.filter((id, i) => batchFacultyIds.indexOf(id) !== i);
      if (dupFaculty.length > 0) {
        const dupFacResult = await db.query(
          `SELECT name FROM faculty WHERE id = ANY($1::text[])`, [dupFaculty]
        );
        for (const f of dupFacResult.rows) {
          errors.push(`Batch Conflict: Faculty ${f.name} is assigned to multiple batches in the same 2-hour slot.`);
        }
      }

      // Lab sharing across non-paired batches (A1 & A2 can share; A3 & A4 can share)
      const labPair1Map = {};
      const labPair2Map = {};
      for (const b of labBatches) {
        if (!b.labId) continue;
        if (b.id === 'A1' || b.id === 'A2') {
          if (!labPair1Map[b.labId]) labPair1Map[b.labId] = [];
          labPair1Map[b.labId].push(b.id);
        } else if (b.id === 'A3' || b.id === 'A4') {
          if (!labPair2Map[b.labId]) labPair2Map[b.labId] = [];
          labPair2Map[b.labId].push(b.id);
        }
      }
      const crossPairLabs = Object.keys(labPair1Map).filter((id) => labPair2Map[id]);
      if (crossPairLabs.length > 0) {
        const dupLabResult = await db.query(
          `SELECT id, name FROM labs WHERE id = ANY($1::text[])`, [crossPairLabs]
        );
        for (const l of dupLabResult.rows) {
          errors.push(
            `Batch Conflict: Lab ${l.name} cannot be shared between ${labPair1Map[l.id].join(', ')} and ${labPair2Map[l.id].join(', ')}. Only paired batches (A1 & A2, or A3 & A4) can share a lab.`
          );
        }
      }

      // Check each batch faculty and lab against ALL existing overlapping assignments (including other lab_batches)
      for (const batch of labBatches) {
        if (batch.facultyId) {
          for (const existing of otherResult.rows) {
            if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
            if (!overlaps(startSlot, duration, existing.start_slot, existing.duration)) continue;
            if (assignmentIncludesFaculty(existing, batch.facultyId)) {
              const facRes = await db.query('SELECT name FROM faculty WHERE id=$1', [batch.facultyId]);
              const facName = facRes.rows[0]?.name || 'Faculty';
              errors.push(
                `Batch ${batch.id} Faculty Conflict: ${facName} is double-booked at ${day} slot ${startSlot}.`
              );
              break;
            }
          }
        }

        // Check each batch lab against existing assignments
        if (batch.labId) {
          for (const existing of otherResult.rows) {
            if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
            if (!overlaps(startSlot, duration, existing.start_slot, existing.duration)) continue;
            if (assignmentIncludesLab(existing, batch.labId)) {
              const labRes  = await db.query('SELECT name FROM labs WHERE id=$1', [batch.labId]);
              const labName = labRes.rows[0]?.name || batch.labId;
              errors.push(`Batch ${batch.id} Lab Conflict: ${labName} is already reserved at this time.`);
              break;
            }
          }
        }
      }
    }

    // 9. Multi-Subject 1-hour mode validation (subject-based, optional faculty & room per subject)
    if (hasMultiSubjects) {
      const msFacultyIds = multiSubjects.map((m) => m.facultyId).filter(Boolean);
      const msRoomIds = multiSubjects.map((m) => m.roomId).filter(Boolean);

      const dupMsFac = msFacultyIds.filter((id, i) => msFacultyIds.indexOf(id) !== i);
      if (dupMsFac.length > 0) {
        const dupFacResult = await db.query(`SELECT name FROM faculty WHERE id = ANY($1::text[])`, [dupMsFac]);
        for (const f of dupFacResult.rows) {
          errors.push(`Multi-Subject Conflict: Faculty ${f.name} is assigned to multiple subjects in the same 1-hour slot.`);
        }
      }

      const dupMsRooms = msRoomIds.filter((id, i) => msRoomIds.indexOf(id) !== i);
      if (dupMsRooms.length > 0) {
        const dupRoomResult = await db.query(`SELECT name FROM rooms WHERE id = ANY($1::text[])`, [dupMsRooms]);
        for (const r of dupRoomResult.rows) {
          errors.push(`Multi-Subject Conflict: Room ${r.name} is assigned to multiple subjects in the same 1-hour slot.`);
        }
      }

      for (let idx = 0; idx < multiSubjects.length; idx++) {
        const entry = multiSubjects[idx];
        if (entry.facultyId) {
          for (const existing of otherResult.rows) {
            if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
            if (!overlaps(startSlot, duration, existing.start_slot, existing.duration)) continue;
            if (assignmentIncludesFaculty(existing, entry.facultyId)) {
              const facRes = await db.query('SELECT name FROM faculty WHERE id=$1', [entry.facultyId]);
              const facName = facRes.rows[0]?.name || 'Faculty';
              errors.push(`Subject ${idx + 1} Faculty Conflict: ${facName} is double-booked at ${day} slot ${startSlot}.`);
              break;
            }
          }
        }
        if (entry.roomId) {
          for (const existing of otherResult.rows) {
            if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
            if (!overlaps(startSlot, duration, existing.start_slot, existing.duration)) continue;
            if (assignmentIncludesRoom(existing, entry.roomId)) {
              const roomRes = await db.query('SELECT name FROM rooms WHERE id=$1', [entry.roomId]);
              const roomName = roomRes.rows[0]?.name || entry.roomId;
              errors.push(`Subject ${idx + 1} Room Conflict: ${roomName} is already occupied at this time.`);
              break;
            }
          }
        }
      }
    }

    // 10. Advanced Lab Mode validation (multiple simultaneous lab subjects, each with A1 & A2 paired batches)
    if (hasAdvancedLabs) {
      const advFacIds = [];
      const labGroupsMap = {};
      for (let gIdx = 0; gIdx < advancedLabSubjects.length; gIdx++) {
        const grp = advancedLabSubjects[gIdx];
        const batches = Array.isArray(grp.batches) ? grp.batches : [];
        for (const b of batches) {
          if (b.facultyId) advFacIds.push(b.facultyId);
          if (b.labId) {
            if (!labGroupsMap[b.labId]) labGroupsMap[b.labId] = new Set();
            labGroupsMap[b.labId].add(gIdx);
          }
        }
      }

      const dupAdvFac = advFacIds.filter((id, i) => advFacIds.indexOf(id) !== i);
      if (dupAdvFac.length > 0) {
        const dupFacResult = await db.query(`SELECT name FROM faculty WHERE id = ANY($1::text[])`, [dupAdvFac]);
        for (const f of dupFacResult.rows) {
          errors.push(`Advanced Lab Conflict: Faculty ${f.name} is assigned to multiple batches simultaneously.`);
        }
      }

      // Paired batches (A1 & A2) within the same subject group CAN share a lab; different subject groups cannot
      const crossGroupLabs = Object.keys(labGroupsMap).filter((lid) => labGroupsMap[lid].size > 1);
      if (crossGroupLabs.length > 0) {
        const dupLabRes = await db.query(`SELECT name FROM labs WHERE id = ANY($1::text[])`, [crossGroupLabs]);
        for (const l of dupLabRes.rows) {
          errors.push(`Advanced Lab Conflict: Lab ${l.name} is assigned to multiple simultaneous lab subjects.`);
        }
      }

      for (let gIdx = 0; gIdx < advancedLabSubjects.length; gIdx++) {
        const grp = advancedLabSubjects[gIdx];
        for (const b of (grp.batches || [])) {
          if (b.facultyId) {
            for (const existing of otherResult.rows) {
              if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
              if (!overlaps(startSlot, duration, existing.start_slot, existing.duration)) continue;
              if (assignmentIncludesFaculty(existing, b.facultyId)) {
                const facRes = await db.query('SELECT name FROM faculty WHERE id=$1', [b.facultyId]);
                const facName = facRes.rows[0]?.name || 'Faculty';
                errors.push(`Lab Subject ${gIdx + 1} (${b.id}): ${facName} is double-booked at ${day} slot ${startSlot}.`);
                break;
              }
            }
          }
          if (b.labId) {
            for (const existing of otherResult.rows) {
              if (sharedGroupId && existing.shared_group_id === sharedGroupId) continue;
              if (!overlaps(startSlot, duration, existing.start_slot, existing.duration)) continue;
              if (assignmentIncludesLab(existing, b.labId)) {
                const labRes = await db.query('SELECT name FROM labs WHERE id=$1', [b.labId]);
                const labName = labRes.rows[0]?.name || b.labId;
                errors.push(`Lab Subject ${gIdx + 1} (${b.id}): ${labName} is already reserved at this time.`);
                break;
              }
            }
          }
        }
      }
    }

    res.json({
      success: true,
      data: {
        hasConflict:           errors.length > 0,
        canBook:               errors.length === 0,
        errors,
        warnings,
        facultyAllocatedHours: currentHours,
        facultyMaxHours:       maxWeeklyHours,
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
