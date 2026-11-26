import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  givingCategoryInputSchema,
  givingCategoryListQuerySchema,
  givingCategoryReorderSchema,
  givingCategoryUpdateSchema,
  type ApiDataResponse,
  type GivingCategoryInput,
  type GivingCategoryListQuery,
  type GivingCategoryReorder,
  type GivingCategoryRow,
  type GivingCategoryUpdate,
} from '@tipme/contracts';
import {
  addGivingCategory,
  archiveGivingCategory,
  deleteGivingCategory,
  listGivingCategories,
  reorderGivingCategories,
  updateGivingCategory,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * TipMe Giving, Task 6 (spec §6.3): an organisation's giving categories. Signed in, under
 * `/v1/me/`; every write needs CSRF. Whoever may not manage a category gets exactly an unknown
 * organisation's answer. With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/me/giving/organisations/:id/categories')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingCategoriesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Query(new ZodValidationPipe(givingCategoryListQuerySchema))
    query: GivingCategoryListQuery,
  ): Promise<ApiDataResponse<GivingCategoryRow[]>> {
    return {
      data: await listGivingCategories(
        this.database.db,
        auth.userId,
        organisationId,
        query,
      ),
    };
  }

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'private, no-store')
  async add(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Body(new ZodValidationPipe(givingCategoryInputSchema))
    body: GivingCategoryInput,
  ): Promise<ApiDataResponse<GivingCategoryRow>> {
    return {
      data: await addGivingCategory(
        this.database.db,
        auth.userId,
        organisationId,
        body,
      ),
    };
  }

  /** Declared before `:categoryId` so "order" is never read as an id. */
  @Put('order')
  @HttpCode(204)
  async reorder(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Body(new ZodValidationPipe(givingCategoryReorderSchema))
    body: GivingCategoryReorder,
  ): Promise<void> {
    await reorderGivingCategories(
      this.database.db,
      auth.userId,
      organisationId,
      body.ids,
    );
  }

  @Patch(':categoryId')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('categoryId') categoryId: string,
    @Body(new ZodValidationPipe(givingCategoryUpdateSchema))
    body: GivingCategoryUpdate,
  ): Promise<ApiDataResponse<GivingCategoryRow>> {
    return {
      data: await updateGivingCategory(
        this.database.db,
        auth.userId,
        organisationId,
        categoryId,
        body,
      ),
    };
  }

  @Post(':categoryId/archive')
  @HttpCode(204)
  async archive(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('categoryId') categoryId: string,
  ): Promise<void> {
    await archiveGivingCategory(
      this.database.db,
      auth.userId,
      organisationId,
      categoryId,
    );
  }

  /** Only a category with no gifts; after verification its slug stays taken (ruling G-R31). */
  @Delete(':categoryId')
  @HttpCode(204)
  async remove(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('categoryId') categoryId: string,
  ): Promise<void> {
    await deleteGivingCategory(
      this.database.db,
      auth.userId,
      organisationId,
      categoryId,
    );
  }
}
