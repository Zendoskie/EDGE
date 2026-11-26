import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  readFileSync('.env.test.local', 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
);

const url = env.TEST_SUPABASE_URL;
const serviceKey = env.TEST_SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) throw new Error('Missing TEST_SUPABASE_URL or TEST_SUPABASE_SERVICE_ROLE_KEY in .env.test.local');
if (!url.includes('bcgvabwzcxihtvsuhgdc')) {
  throw new Error(`Refusing to seed unexpected project: ${url}`);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const PASSWORD = 'Edgetest123!';
const INSTRUCTOR_EMAIL = 'instructor@test.local';
const STUDENTS = [
  { email: 'student1@test.local', fullName: 'Alex Reyes', studentId: '22-1-70001' },
  { email: 'student2@test.local', fullName: 'Bianca Cruz', studentId: '22-1-70002' },
  { email: 'student3@test.local', fullName: 'Carlo Santos', studentId: '22-1-70003' },
  { email: 'student4@test.local', fullName: 'Dana Villanueva', studentId: '22-1-70004' },
  { email: 'student5@test.local', fullName: 'Eli Mendoza', studentId: '22-1-70005' },
];

async function findUser(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
}

async function ensureUser({ email, fullName, role, studentId = null }) {
  let user = await findUser(email);
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: fullName, role },
    });
    if (error) throw error;
    user = data.user;
    console.log(`created ${role}: ${email}`);
  } else {
    console.log(`reused ${role}: ${email}`);
  }

  const { error: profileError } = await admin.from('profiles').upsert(
    {
      user_id: user.id,
      full_name: fullName,
      email,
      account_status: 'approved',
      student_id: studentId,
    },
    { onConflict: 'user_id' },
  );
  if (profileError) throw profileError;

  const { error: roleError } = await admin
    .from('user_roles')
    .upsert({ user_id: user.id, role }, { onConflict: 'user_id,role' });
  if (roleError) throw roleError;

  return user;
}

async function ensureProgram() {
  const { data: existing, error } = await admin
    .from('programs')
    .select('*')
    .eq('code', 'BSCS')
    .maybeSingle();
  if (error) throw error;
  if (existing) return existing;

  const { data, error: insertError } = await admin
    .from('programs')
    .insert({ name: 'BS Computer Science', code: 'BSCS', description: 'Test program for EDGE revisions' })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return data;
}

async function ensureSubject(programId, instructorId) {
  const { data: existing, error } = await admin
    .from('subjects')
    .select('*')
    .eq('code', 'BSCS-401')
    .maybeSingle();
  if (error) throw error;
  if (existing) {
    const { data, error: updateError } = await admin
      .from('subjects')
      .update({ instructor_id: instructorId, program_id: programId })
      .eq('id', existing.id)
      .select('*')
      .single();
    if (updateError) throw updateError;
    return data;
  }

  const { data, error: insertError } = await admin
    .from('subjects')
    .insert({
      name: 'Capstone Project 1',
      code: 'BSCS-401',
      program_id: programId,
      instructor_id: instructorId,
      semester: '1st Semester',
      academic_year: '2026-2027',
    })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return data;
}

async function ensureEnrollments(subjectId, studentIds) {
  const rows = studentIds.map((studentId) => ({ subject_id: subjectId, student_id: studentId, status: 'active' }));
  const { error } = await admin.from('enrollments').upsert(rows, { onConflict: 'student_id,subject_id' });
  if (error) throw error;
}

async function ensureActivity(subjectId, instructorId, activity) {
  const { data: existing, error } = await admin
    .from('activities')
    .select('*')
    .eq('subject_id', subjectId)
    .eq('title', activity.title)
    .maybeSingle();
  if (error) throw error;
  if (existing) return existing;

  const { data, error: insertError } = await admin
    .from('activities')
    .insert({
      subject_id: subjectId,
      created_by: instructorId,
      title: activity.title,
      type: activity.type,
      max_score: activity.maxScore,
    })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return data;
}

async function main() {
  console.log(`Seeding ${url}`);
  const instructor = await ensureUser({
    email: INSTRUCTOR_EMAIL,
    fullName: 'Test Instructor',
    role: 'instructor',
  });

  const students = [];
  for (const student of STUDENTS) {
    students.push(await ensureUser({ ...student, role: 'student' }));
  }

  const program = await ensureProgram();
  const subject = await ensureSubject(program.id, instructor.id);
  await ensureEnrollments(subject.id, students.map((student) => student.id));

  const { error: gradingError } = await admin.from('subject_grading_systems').upsert(
    {
      subject_id: subject.id,
      activity_weight: 40,
      project_weight: 20,
      attendance_weight: 10,
      exam_weight: 30,
      created_by: instructor.id,
    },
    { onConflict: 'subject_id' },
  );
  if (gradingError) throw gradingError;

  const activities = [];
  for (const activity of [
    { title: 'Activity 1: Requirements Analysis', type: 'activity', maxScore: 50 },
    { title: 'Activity 2: Use Case Modeling', type: 'activity', maxScore: 50 },
    { title: 'Project: Sprint 1 Demo', type: 'project', maxScore: 100 },
    { title: 'Midterm Exam', type: 'midterm_exam', maxScore: 100 },
    { title: 'Final Exam', type: 'final_exam', maxScore: 100 },
  ]) {
    activities.push(await ensureActivity(subject.id, instructor.id, activity));
  }

  const sampleScores = [
    [48, 45, 92, 88],
    [40, 38, 85, 79],
    [35, 30, 74, 68],
    [50, 47, 96, 94],
  ];
  const rows = [];
  for (let i = 0; i < sampleScores.length; i++) {
    for (let j = 0; j < sampleScores[i].length; j++) {
      rows.push({
        activity_id: activities[j].id,
        student_id: students[i].id,
        score: sampleScores[i][j],
        assessment_type: activities[j].type,
        graded_by: instructor.id,
        graded_at: new Date().toISOString(),
      });
    }
  }
  const { error: scoreError } = await admin
    .from('submissions')
    .upsert(rows, { onConflict: 'activity_id,student_id' });
  if (scoreError) throw scoreError;

  console.log('\nSeed complete.');
  console.log(`Subject: ${subject.name} (${subject.code}) — ${subject.id}`);
  console.log(`Instructor: ${INSTRUCTOR_EMAIL} / ${PASSWORD}`);
  console.log(`Students: ${STUDENTS.map((s) => s.email).join(', ')} / ${PASSWORD}`);
  console.log(`Student IDs: ${STUDENTS.map((s) => s.studentId).join(', ')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
