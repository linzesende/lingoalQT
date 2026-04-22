import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import AppLayout from "@/components/AppLayout";
import ClassesPage from "@/pages/ClassesPage";
import ExamsPage from "@/pages/ExamsPage";
import AnswersPage from "@/pages/AnswersPage";
import DocsPage from "@/pages/DocsPage";
import Index from "@/pages/Index";
import MistakesPage from "@/pages/MistakesPage";
import ReportsPage from "@/pages/ReportsPage";
import NotFound from "./pages/NotFound.tsx";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<Index />} />
            <Route path="/classes" element={<ClassesPage />} />
            <Route path="/exams" element={<ExamsPage />} />
            <Route path="/exams/:grade" element={<ExamsPage />} />
            <Route path="/exams/:grade/:term" element={<ExamsPage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="/answers" element={<AnswersPage />} />
            <Route path="/mistakes" element={<MistakesPage />} />
            <Route path="/reports" element={<ReportsPage />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
