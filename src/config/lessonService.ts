import { collection, getDocs } from "firebase/firestore";
import { apiClient } from "../services/apiClient";
import type { Course, Lesson, Topic, TopicEdge } from "../types/domain";
import { db } from "./firebase";

export type { Lesson };

export const SAMPLE_COURSES: Course[] = [
  {
    courseId: "course_networks",
    title: "Computer Networks",
    description: "TCP/IP, CIDR subnetting, routing algorithms, congestion control, security, and cloud SDN.",
    subject: "Computer Networks",
    difficulty: "Intermediate",
    isPublished: true,
    isSampleData: true,
  },
  {
    courseId: "course_cs_ai",
    title: "CS, AI & Deep Learning",
    description: "Programming, Data Structures, Probability, Algorithms, Machine Learning, Deep Learning & RAG.",
    subject: "Artificial Intelligence",
    difficulty: "Intermediate",
    isPublished: true,
    isSampleData: true,
  },
  {
    courseId: "course_databases",
    title: "Database Systems & SQL",
    description: "Relational modeling, SQL joins, normalization, B-Tree indexing, ACID, and sharding.",
    subject: "Database Systems",
    difficulty: "Intermediate",
    isPublished: true,
    isSampleData: true,
  },
  {
    courseId: "course_calculus_la",
    title: "Math for AI: Calculus & Linear Algebra",
    description: "Vectors, SVD eigenvalues, gradients, Bayesian inference, and convex optimization.",
    subject: "Mathematics for AI",
    difficulty: "Intermediate",
    isPublished: true,
    isSampleData: true,
  },
  {
    courseId: "course_rn_basics",
    title: "React Native & Mobile Systems",
    description: "Expo Router, declarative mobile UI, offline-first sync, and adaptive UX.",
    subject: "Mobile Engineering",
    difficulty: "Beginner",
    isPublished: true,
    isSampleData: true,
  },
];

export const SAMPLE_LESSONS: Lesson[] = [
  {
    id: "react-native-basics",
    lessonId: "react-native-basics",
    courseId: "course_rn_basics",
    topicId: "topic_rn_basics",
    title: "React Native Basics",
    description: "Build accessible mobile screens with Expo Router and offline queues.",
    difficulty: "Beginner",
    subject: "Mobile Engineering",
    estimatedMinutes: 15,
    contentMarkdown:
      "### Declarative Mobile UI\nReact Native maps `<View>`, `<Text>`, and `<Pressable>` directly to native components.\n\n### Offline-First Events\nAttach an `idempotencyKey` to every learning event so retries never double-count mastery.",
    checkpoints: ["Explain how an idempotencyKey prevents duplicate mastery updates."],
    isAIGenerated: false,
    isSampleData: true,
    progress: 60,
  },
  {
    id: "lesson_net_fundamentals",
    lessonId: "lesson_net_fundamentals",
    courseId: "course_networks",
    topicId: "topic_net_fundamentals",
    title: "Networking Fundamentals & Layered Models",
    description: "OSI vs TCP/IP layers, packet switching, and encapsulation.",
    difficulty: "Beginner",
    subject: "Computer Networks",
    estimatedMinutes: 15,
    contentMarkdown:
      "### Layered Architecture\nTCP/IP splits communication into Application, Transport, Internet, and Link layers.\n\n### Key Metrics\nBandwidth, propagation delay, and Round-Trip Time (RTT).",
    checkpoints: ["Trace how an HTTP payload is encapsulated down to a frame."],
    isAIGenerated: false,
    isSampleData: true,
    progress: 30,
  },
  {
    id: "lesson_ip_subnetting",
    lessonId: "lesson_ip_subnetting",
    courseId: "course_networks",
    topicId: "topic_ip_subnetting",
    title: "CIDR Notation & IP Subnetting",
    description: "Calculate subnet masks, network prefixes, and usable host counts.",
    difficulty: "Intermediate",
    subject: "Computer Networks",
    estimatedMinutes: 15,
    contentMarkdown:
      "### CIDR Prefix Notation\nIn `192.168.10.0/26`, 26 bits identify the network and 6 bits identify hosts (`2^6 - 2 = 62` usable hosts).",
    checkpoints: ["Compute usable hosts for a /27 IPv4 subnet."],
    isAIGenerated: false,
    isSampleData: true,
    progress: 20,
  },
];

export async function getCourses(): Promise<{ courses: Course[]; isSample: boolean }> {
  try {
    const res = await apiClient.request<{ courses: Course[] }>("/api/v1/courses");
    return { courses: res.courses, isSample: false };
  } catch {
    return { courses: SAMPLE_COURSES, isSample: true };
  }
}

export async function getCourseLessons(
  courseId: string
): Promise<{ lessons: Lesson[]; isSample: boolean }> {
  try {
    const res = await apiClient.request<{ lessons: Lesson[] }>(
      `/api/v1/courses/${courseId}/lessons`
    );
    return { lessons: res.lessons, isSample: false };
  } catch {
    return {
      lessons: SAMPLE_LESSONS.filter((l) => l.courseId === courseId),
      isSample: true,
    };
  }
}

export async function getCourseTopics(
  courseId: string
): Promise<{ topics: Topic[]; edges: TopicEdge[]; isSample: boolean }> {
  try {
    const res = await apiClient.request<{ topics: Topic[]; edges: TopicEdge[] }>(
      `/api/v1/courses/${courseId}/topics`
    );
    return { ...res, isSample: false };
  } catch {
    return { topics: [], edges: [], isSample: true };
  }
}

export async function getLessonById(lessonId: string): Promise<Lesson | null> {
  try {
    return await apiClient.request<Lesson>(`/api/v1/lessons/${lessonId}`);
  } catch {
    return SAMPLE_LESSONS.find((l) => l.lessonId === lessonId || l.id === lessonId) ?? null;
  }
}

export async function getLessons(): Promise<Lesson[]> {
  try {
    const res = await apiClient.request<{ courses: Course[] }>("/api/v1/courses");
    const lists = await Promise.all(
      res.courses.map((c) =>
        apiClient.request<{ lessons: Lesson[] }>(`/api/v1/courses/${c.courseId}/lessons`)
      )
    );
    return lists.flatMap((x) => x.lessons);
  } catch {
    try {
      const lessonsRef = collection(db, "lessons");
      const snapshot = await getDocs(lessonsRef);
      if (!snapshot.empty) {
        return snapshot.docs.map((document) => ({
          id: document.id,
          lessonId: document.id,
          ...document.data(),
        })) as Lesson[];
      }
    } catch {
      // Fall back to clearly flagged sample lessons
    }
    return SAMPLE_LESSONS;
  }
}
