import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { enforceRateLimit, writeRateLimit } from '@/lib/rate-limit'

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const limited = await enforceRateLimit(writeRateLimit, request, session.user.id)
    if (limited) return limited

    const { userId, courseId, lessonId } = await request.json()

    if (userId && userId !== session.user.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    if (!courseId || !lessonId) {
      return NextResponse.json(
        { error: 'Course ID and lesson ID are required' },
        { status: 400 }
      )
    }

    const lesson = await prisma.lesson.findFirst({
      where: { id: lessonId, courseId },
      select: { id: true, isFree: true },
    })

    if (!lesson) {
      return NextResponse.json(
        { error: 'Lesson not found in this course' },
        { status: 404 }
      )
    }

    if (!lesson.isFree) {
      const enrollment = await prisma.enrollment.findUnique({
        where: {
          userId_courseId: { userId: session.user.id, courseId },
        },
        select: { id: true },
      })
      if (!enrollment) {
        return NextResponse.json(
          { error: 'You need to enroll in this course' },
          { status: 403 }
        )
      }
    }

    const progress = await prisma.progress.upsert({
      where: {
        userId_lessonId: {
          userId: session.user.id,
          lessonId,
        },
      },
      update: {
        completed: true,
        completedAt: new Date(),
      },
      create: {
        userId: session.user.id,
        courseId,
        lessonId,
        completed: true,
        completedAt: new Date(),
      },
    })

    return NextResponse.json({ progress })
  } catch (error) {
    console.error('Progress error:', error)
    return NextResponse.json(
      { error: 'Something went wrong' },
      { status: 500 }
    )
  }
}

