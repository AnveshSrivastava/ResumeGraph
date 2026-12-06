import { Router } from 'express';
import {
  createResumeHandler,
  getResumeByIdHandler,
  listResumesHandler,
  deleteResumeHandler,
  uploadResumeHandler,
  structureResumeHandler,
  ingestResumeHandler,
} from '../controllers/resume.controller';
import { uploadResumeMiddleware } from '../middlewares/upload.middleware';

const resumeRouter = Router();

// End-to-end Ingestion: Upload -> Extract -> Structure -> Persist
resumeRouter.post('/resumes/ingest', uploadResumeMiddleware, ingestResumeHandler);

// Upload & extract raw text from PDF / DOCX
resumeRouter.post('/resumes/upload', uploadResumeMiddleware, uploadResumeHandler);

// AI Structuring from raw text
resumeRouter.post('/resumes/structure', structureResumeHandler);

// CRUD operations
resumeRouter.post('/resumes', createResumeHandler);
resumeRouter.get('/resumes', listResumesHandler);
resumeRouter.get('/resumes/:id', getResumeByIdHandler);
resumeRouter.delete('/resumes/:id', deleteResumeHandler);

export { resumeRouter };
