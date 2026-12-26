import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import type OpenAI from 'openai'
import { getOpenAI, OPENAI_MODEL, sanitizeHistory } from '@/lib/openai'
import { generateLocalTutorResponse } from '@/lib/local-tutor'
import { aiRateLimit, enforceRateLimit } from '@/lib/rate-limit'

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const limited = await enforceRateLimit(aiRateLimit, request, session.user.id)
    if (limited) return limited

    const { message, history } = await request.json()

    if (typeof message !== 'string' || !message.trim()) {
      return NextResponse.json(
        { error: 'Message is required' },
        { status: 400 }
      )
    }

    const openai = getOpenAI()
    if (!openai) {
      const response = generateLocalTutorResponse(message, sanitizeHistory(history))
      return NextResponse.json({ response, mode: 'local' })
    }

    const systemPrompt = `You are an AI tutor helping a student learn. Your role is to:
1. Answer questions clearly and concisely
2. Help explain concepts in simple terms
3. Provide examples when helpful
4. Encourage the student's learning
5. If asked about something you don't know, be honest and suggest resources

Keep responses concise and focused on helping the student understand.`

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
    ]

    messages.push(...sanitizeHistory(history))

    messages.push({ role: 'user', content: message })

    const completion = await openai.chat.completions.create({
      model: OPENAI_MODEL,
      messages,
      temperature: 0.7,
      max_tokens: 500,
    })

    const response = completion.choices[0]?.message?.content || 'Sorry, I could not generate a response.'

    return NextResponse.json({ response, mode: 'openai' })
  } catch (error) {
    console.error('AI chat error:', error)
    return NextResponse.json(
      { error: 'Failed to get AI response' },
      { status: 500 }
    )
  }
}

