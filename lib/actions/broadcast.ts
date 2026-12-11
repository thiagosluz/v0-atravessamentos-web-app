"use server"

import { ensureAdmin } from "@/lib/utils/auth-guard"
import { sendNewsBroadcast, type BroadcastNewsProps } from "@/lib/server/send-broadcast"
import { type ActionResponse } from "@/types/admin"

export async function broadcastNews(props: BroadcastNewsProps): Promise<ActionResponse> {
  try {
    await ensureAdmin()
  } catch (error: any) {
    return { success: false, error: error.message }
  }
  return sendNewsBroadcast(props)
}
