import { type NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@supabase/ssr"
import { isStaffUser } from "@/lib/utils/staff"

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  try {
    const { data: { user } } = await supabase.auth.getUser()

    const isStaff = isStaffUser(user)

    // Protect /admin — only authenticated staff members may enter
    if (!isStaff && request.nextUrl.pathname.startsWith("/admin")) {
      const loginUrl = new URL("/login", request.url)
      if (user) loginUrl.searchParams.set("erro", "sem-permissao")
      return NextResponse.redirect(loginUrl)
    }

    // If logged in as staff and visiting /login, redirect to admin
    if (isStaff && request.nextUrl.pathname === "/login") {
      return NextResponse.redirect(new URL("/admin", request.url))
    }
  } catch (error) {
    console.error("Erro na validação de sessão no proxy:", error)
    // Em caso de erro ao obter o usuário, se estiver na área administrativa, redireciona para o login por segurança
    if (request.nextUrl.pathname.startsWith("/admin")) {
      return NextResponse.redirect(new URL("/login", request.url))
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
