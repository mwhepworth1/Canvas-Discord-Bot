/** Canvas API response types. These map to the Canvas REST API v1 responses. */

export interface CanvasCourse {
  id: number;
  name: string;
  course_code: string;
  enrollments?: CanvasEnrollment[];
  workflow_state: string;
  created_at: string;
  updated_at: string;
}

export interface CanvasEnrollment {
  type: string;
  role: string;
  enrollment_state: string;
  computed_current_score: number | null;
  computed_current_grade: string | null;
  computed_final_score: number | null;
  computed_final_grade: string | null;
}

export interface CanvasAssignment {
  id: number;
  name: string;
  description: string | null;
  html_url: string;
  due_at: string | null;
  points_possible: number;
  course_id: number;
  submission?: CanvasSubmission;
  has_submitted_submissions: boolean;
}

export interface CanvasSubmission {
  id: number;
  assignment_id: number;
  score: number | null;
  grade: string | null;
  submitted_at: string | null;
  workflow_state: string;
  late: boolean;
  missing: boolean;
  graded_at: string | null;
}

export interface CanvasUserProfile {
  id: number;
  name: string;
  login_id: string;
  avatar_url: string;
}

export interface CanvasPaginatedResponse<T> {
  data: T[];
  nextUrl: string | null;
}
