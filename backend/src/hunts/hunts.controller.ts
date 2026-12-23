import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { HuntsService } from './hunts.service.js';
import {
  CreateHuntDto,
  FindHuntsQueryDto,
  ReorderHuntStopsDto,
  UpdateHuntDto,
} from './dto/hunt.dto.js';
import { DiscoverHuntStopDto, JoinHuntDto, ReportLocationDto } from './dto/join-hunt.dto.js';
import {
  ReviewPhotoSubmissionDto,
  SubmitPhotoProofDto,
  UseHintDto,
} from './dto/competition.dto.js';
import { CurrentUser, OptionalAuth, type RequestUser } from '../common/decorators/auth.decorators.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';

/**
 * `/api/v1/hunts` — the REST implementation of the frontend's `GameRepository`
 * interface.
 *
 * Authoring, publishing and the creator's player report all require a signed-in
 * player: a hunt carries its discovery keys, so anonymous read access would be
 * anonymous cheating.
 *
 * Joining, a player's own progress and the stop gate are `@OptionalAuth` instead:
 * most players arrive from a share link with no account, and requiring one left
 * the creator's player list silently missing exactly the people a hunt is
 * advertised to. Those three identify a guest by their `guestToken`, which is
 * scoped to the single hunt it was issued for.
 */
@ApiTags('hunts')
@ApiBearerAuth()
@Controller('hunts')
export class HuntsController {
  constructor(private readonly hunts: HuntsService) {}

  @Get()
  @ApiOperation({ summary: 'Hunts created by (?mine) or joined by (?joined) the caller' })
  findAll(@CurrentUser() user: RequestUser, @Query() query: FindHuntsQueryDto) {
    return this.hunts.findAll(user.id, query);
  }

  @Post()
  @ApiOperation({ summary: 'Create a hunt (stops from `nodeIds` or full `stops` details)' })
  create(@CurrentUser() user: RequestUser, @Body() dto: CreateHuntDto) {
    return this.hunts.create(user.id, dto);
  }

  /**
   * `POST /hunts/join` must be declared before `GET /:huntId` is not enough —
   * Nest matches in declaration order, so the literal route is listed first to
   * keep `/hunts/join` from ever being read as a hunt id.
   */
  @Post('join')
  @OptionalAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Join a published hunt by share code or id (idempotent, guests allowed)',
  })
  join(@CurrentUser() user: RequestUser | undefined, @Body() dto: JoinHuntDto) {
    return this.hunts.join(user, dto);
  }

  @Get('by-code/:code/preview')
  @OptionalAuth()
  @ApiOperation({
    summary: 'Sanitized public preview of a published hunt (no keys, clues, answers, or coordinates)',
  })
  findPreviewByShareCode(@Param('code') code: string) {
    return this.hunts.findPreviewByShareCode(code);
  }

  @Get('by-code/:code')
  @OptionalAuth()
  @ApiOperation({
    summary:
      'Sanitized public preview of a published hunt by its 6-character share code (no keys, clues, answers, or coordinates)',
  })
  findByShareCode(@Param('code') code: string) {
    return this.hunts.findByShareCode(code);
  }

  @Get(':huntId')
  @ApiOperation({ summary: 'One hunt with its stops (author or participant only)' })
  findOne(@CurrentUser() user: RequestUser, @Param('huntId') huntId: string) {
    return this.hunts.findOne(huntId, user.id);
  }

  @Patch(':huntId')
  @ApiOperation({ summary: 'Update a hunt (author only)' })
  update(
    @CurrentUser() user: RequestUser,
    @Param('huntId') huntId: string,
    @Body() dto: UpdateHuntDto,
  ) {
    return this.hunts.update(user.id, huntId, dto);
  }

  /**
   * `PATCH /hunts/:huntId/stops/order` — reorder the hunt's stops.
   *
   * Declared before `:huntId`'s sibling routes, matching this controller's
   * convention of listing literal paths first. (`:huntId` would not actually
   * swallow it — the pattern is one segment and this path is four — but keeping
   * the literal-first rule means nobody has to re-derive that.)
   *
   * Author-only, and the body must be an exact permutation of this hunt's own
   * stop ids; anything else is a 422 before a single row is touched.
   */
  @Patch(':huntId/stops/order')
  @ApiOperation({
    summary:
      'Reorder a hunt’s stops (author only). Body: every HuntNode id in the new order.',
  })
  reorderStops(
    @CurrentUser() user: RequestUser,
    @Param('huntId') huntId: string,
    @Body() dto: ReorderHuntStopsDto,
  ) {
    return this.hunts.reorderStops(user.id, huntId, dto);
  }

  @Delete(':huntId')
  @ApiOperation({ summary: 'Delete a hunt (author only)' })
  remove(@CurrentUser() user: RequestUser, @Param('huntId') huntId: string) {
    return this.hunts.remove(user.id, huntId);
  }

  @Post(':huntId/publish')
  @ApiOperation({ summary: 'Publish a hunt — deals a fresh route and returns the share code' })
  publish(@CurrentUser() user: RequestUser, @Param('huntId') huntId: string) {
    return this.hunts.publish(user.id, huntId);
  }

  /**
   * The creator's progress report. Declared before `:huntId`'s sibling routes so
   * the literal segment is matched by Nest in declaration order.
   */
  @Get(':huntId/players')
  @ApiOperation({
    summary: "Every player of this hunt with their checkpoint timeline (author only)",
  })
  listPlayers(
    @CurrentUser() user: RequestUser,
    @Param('huntId') huntId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.hunts.listPlayers(user.id, huntId, query);
  }

  @Get(':huntId/progress')
  @OptionalAuth()
  @ApiOperation({ summary: "The caller's own round: route, discovered stops, status" })
  progress(
    @CurrentUser() user: RequestUser | undefined,
    @Param('huntId') huntId: string,
    @Query('guestToken') guestToken?: string,
  ) {
    return this.hunts.getProgress(user, huntId, guestToken);
  }

  @Post(':huntId/location')
  @OptionalAuth()
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Report your current position so the hunt creator can see it',
  })
  reportLocation(
    @CurrentUser() user: RequestUser | undefined,
    @Param('huntId') huntId: string,
    @Body() dto: ReportLocationDto,
  ) {
    return this.hunts.reportLocation(user, huntId, dto);
  }

  @Post(':huntId/discover')
  @OptionalAuth()
  @ApiOperation({ summary: 'Clear the next stop in your route (server-side key + question gate)' })
  discover(
    @CurrentUser() user: RequestUser | undefined,
    @Param('huntId') huntId: string,
    @Body() dto: DiscoverHuntStopDto,
  ) {
    return this.hunts.discover(user, huntId, dto);
  }

  @Post(':huntId/hint')
  @OptionalAuth()
  @ApiOperation({
    summary: 'Unlock a stop’s optional hint (applies configured point/time penalty once)',
  })
  useHint(
    @CurrentUser() user: RequestUser | undefined,
    @Param('huntId') huntId: string,
    @Body() dto: UseHintDto,
  ) {
    return this.hunts.useHint(user, huntId, dto);
  }

  @Post(':huntId/photo-proof')
  @OptionalAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Upload a PHOTO_PROOF image to Supabase Storage for host approval',
  })
  submitPhotoProof(
    @CurrentUser() user: RequestUser | undefined,
    @Param('huntId') huntId: string,
    @Body() dto: SubmitPhotoProofDto,
  ) {
    return this.hunts.submitPhotoProof(user, huntId, dto);
  }

  @Get(':huntId/photo-proofs')
  @ApiOperation({ summary: 'List photo proof submissions for host review (author only)' })
  listPhotoProofs(
    @CurrentUser() user: RequestUser,
    @Param('huntId') huntId: string,
    @Query('status') status?: string,
  ) {
    return this.hunts.listPhotoSubmissions(user.id, huntId, status);
  }

  @Patch(':huntId/photo-proofs/:submissionId')
  @ApiOperation({ summary: 'Approve or reject a photo proof submission (author only)' })
  reviewPhotoProof(
    @CurrentUser() user: RequestUser,
    @Param('huntId') huntId: string,
    @Param('submissionId') submissionId: string,
    @Body() dto: ReviewPhotoSubmissionDto,
  ) {
    return this.hunts.reviewPhotoSubmission(user.id, huntId, submissionId, dto);
  }

  @Get(':huntId/leaderboard')
  @OptionalAuth()
  @ApiOperation({ summary: 'Ranked team leaderboard for a hunt (no GPS/keys/tokens)' })
  leaderboard(@Param('huntId') huntId: string) {
    return this.hunts.getLeaderboard(huntId);
  }
}