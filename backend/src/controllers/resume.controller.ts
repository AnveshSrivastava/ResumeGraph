import { Request, Response, NextFunction } from 'express';
import { resumeService } from '../services/resume.service';
import { documentExtractionService } from '../services/extraction/document.service';
import { resumeStructurer } from '../services/ai/resume.structurer';
import { resumeIngestionService } from '../services/resume-ingestion.service';
import {
  createResumeRequestSchema,
  structureResumeRequestSchema,
  uuidParamSchema,
} from '../schemas/resume.schema';
import { AppError } from '../middlewares/errorHandler';

/**
 * Retrieves the authenticated user ID attached by server-side authentication middleware.
 * Never trusts client-supplied headers such as `x-user-id`.
 */
function requireAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError('Authentication required', 401);
  }
  return uuidParamSchema.parse(req.user.id);
}

export async function ingestResumeHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireAuthenticatedUserId(req);

    if (!req.file) {
      throw new AppError('No resume file provided. Please attach a file under field name "resume"', 400);
    }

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
    const userId = requireAuthenticatedUserId(req);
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
    const userId = requireAuthenticatedUserId(req);
    const resumeId = uuidParamSchema.parse(req.params.id);
    const result = await resumeService.getResumeById(resumeId, userId);

    if (!result) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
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
    const userId = requireAuthenticatedUserId(req);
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
    const userId = requireAuthenticatedUserId(req);
    const resumeId = uuidParamSchema.parse(req.params.id);
    const deleted = await resumeService.softDeleteResume(resumeId, userId);

    if (!deleted) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }

    res.status(200).json({
      success: true,
      message: 'Resume successfully deleted',
    });
  } catch (error) {
    next(error);
  }
}
