import { Request, Response, NextFunction } from 'express';
import { resumeService } from '../services/resume.service';
import { documentExtractionService } from '../services/extraction/document.service';
import { resumeStructurer } from '../services/ai/resume.structurer';
import { resumeIngestionService } from '../services/resume-ingestion.service';
import {
  createResumeRequestSchema,
  structureResumeRequestSchema,
} from '../schemas/resume.schema';
import { AppError } from '../middlewares/errorHandler';

// Temporary placeholder until Phase 2 authentication middleware attaches req.user.id
function getRequestUserId(req: Request): string {
  const headerUserId = req.header('x-user-id');
  if (!headerUserId) {
    throw new AppError('Authentication required (Phase 2 pending)', 401);
  }
  return headerUserId;
}

export async function ingestResumeHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError('No resume file provided. Please attach a file under field name "resume"', 400);
    }

    const userId = getRequestUserId(req);
    const ingested = await resumeIngestionService.ingestResume(
      userId,
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );

    res.status(201).json({
      success: true,
      data: ingested,
    });
  } catch (error) {
    next(error);
  }
}

export async function structureResumeHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const validated = structureResumeRequestSchema.parse(req.body);
    const structuredData = await resumeStructurer.structureResumeText(validated.text);

    res.status(200).json({
      success: true,
      data: structuredData,
    });
  } catch (error) {
    next(error);
  }
}

export async function uploadResumeHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError('No resume file uploaded', 400);
    }

    const extracted = await documentExtractionService.extractDocumentText(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );

    res.status(200).json({
      success: true,
      data: extracted,
    });
  } catch (error) {
    next(error);
  }
}

export async function createResumeHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = getRequestUserId(req);
    const validated = createResumeRequestSchema.parse(req.body);
    const result = await resumeService.createResume(
      userId,
      validated.title,
      validated.data,
      validated.initialCommitMessage
    );

    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getResumeByIdHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = getRequestUserId(req);
    const { id } = req.params;
    const result = await resumeService.getResumeById(id, userId);

    if (!result) {
      throw new AppError(`Resume not found with id: ${id}`, 404);
    }

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function listResumesHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = getRequestUserId(req);
    const results = await resumeService.listResumes(userId);

    res.status(200).json({
      success: true,
      data: results,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteResumeHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = getRequestUserId(req);
    const { id } = req.params;
    const deleted = await resumeService.softDeleteResume(id, userId);

    if (!deleted) {
      throw new AppError(`Resume not found with id: ${id}`, 404);
    }

    res.status(200).json({
      success: true,
      message: 'Resume successfully deleted',
    });
  } catch (error) {
    next(error);
  }
}
