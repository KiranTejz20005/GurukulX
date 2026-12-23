import { AppSidebar } from "@/components/layout/Sidebar"
import { Topbar } from "@/components/layout/Topbar"
import { VerifyEmailBanner } from "@/components/layout/VerifyEmailBanner"
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar"

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <SidebarProvider>
      <AppSidebar />
      {/* SidebarInset is the page's <main>. min-w-0 lets wide tables scroll inside it instead of widening the page. */}
      <SidebarInset className="min-w-0">
        <Topbar />
        <VerifyEmailBanner />
        <div className="flex-1 overflow-y-auto px-4 py-6" suppressHydrationWarning>
          <div className="mx-auto w-full max-w-6xl" suppressHydrationWarning>
            {children}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
